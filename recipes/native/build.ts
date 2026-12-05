/**
 * Native builds: locally, in a local container for the platform of the servers, or
 * on each server. Internal to the compiled-language recipes.
 */
import { randomUUID } from 'node:crypto'
import type { BuildContainer } from '../../src/task/container.ts'
import { execa } from 'execa'
import { open } from 'node:fs/promises'
import { join, posix } from 'node:path'
import type { Host } from '../../src/types.ts'
import type { CatapultLogger } from '../../src/logger.ts'
import { Verbose } from '../../src/enums.ts'
import { bin } from '../../src/task.ts'
import { q, ssh } from '../../src/utils.ts'
import { platformFromArch, project } from '../oci/config.ts'
import { localEngine } from '../oci/engine.ts'
import { failureOutput } from '../oci/output.ts'
import {
  type BuildLocation,
  type Target,
  type Toolchain,
  nativeBuild,
  outputDir,
  toolchain,
} from './config.ts'
import {
  compareVersions,
  elfIsStatic,
  elfPlatform,
  localPlatform,
  parseLibc,
  type ElfReader,
} from './target.ts'

export interface Request {
  host: Host
  target: Target
  logger: CatapultLogger
  verbose: number
}

export interface LocalBuild {
  /** Local directory holding the binary. */
  out: string
  binary: string
}

const CONTAINER_ROOT = '/src'

function libcError(
  host: Host,
  where: string,
  built: Pick<Target, 'libc' | 'glibc'>,
  target: Target
) {
  if (target.libc === 'musl' && built.libc === 'gnu') {
    return `[${host.name}] the server uses musl libc but ${where} links against glibc: use a musl builder image (build.image)`
  }
  if (target.libc === 'gnu' && built.libc === 'gnu' && built.glibc && target.glibc) {
    if (compareVersions(built.glibc, target.glibc) > 0) {
      return `[${host.name}] ${where} uses glibc ${built.glibc} but the server has ${target.glibc}: the binary would not start. Use an older builder image (build.image)`
    }
  }
  return null
}

export async function checkBinary(
  request: Request,
  file: string,
  requireStatic = false
): Promise<void> {
  const handle = await open(file, 'r').catch(() => null)
  if (!handle) throw new Error(`[${request.host.name}] the build did not produce ${file}`)
  try {
    await checkElf(request, file, requireStatic, async (offset, length) => {
      const buffer = Buffer.alloc(length)
      const { bytesRead } = await handle.read(buffer, 0, length, offset)
      return buffer.subarray(0, bytesRead)
    })
  } finally {
    await handle.close()
  }
}

async function checkElf(request: Request, file: string, requireStatic: boolean, read: ElfReader) {
  const header = await read(0, requireStatic ? 64 : 20)
  const platform = elfPlatform(header)
  if (platform !== request.target.platform) {
    throw new Error(
      `[${request.host.name}] ${file} is ${platform ? `a ${platform} binary` : 'not a Linux binary'} but the server runs ${request.target.platform}`
    )
  }
  if (requireStatic && !(await elfIsStatic(header, read))) {
    throw new Error(`[${request.host.name}] expected a statically linked Linux binary at ${file}`)
  }
}

function step(request: Request, message: string) {
  if (request.verbose >= Verbose.NORMAL) request.logger.step(request.host.name, message)
}

/** Refuses a local build that cannot produce a binary for the server platform. */
export function assertLocalBuild(tool: Toolchain, host: Host, target: Target): void {
  const local = localPlatform()
  const canCrossCompile =
    typeof tool.crossCompiles === 'function' ? tool.crossCompiles(target) : tool.crossCompiles
  if (local !== target.platform && !canCrossCompile) {
    throw new Error(
      `[${host.name}] ${tool.name} cannot build ${target.platform} binaries on this machine (${local ?? process.platform}): use build.location "container" or "remote"`
    )
  }
}

async function buildLocal(tool: Toolchain, request: Request): Promise<LocalBuild> {
  const root = process.cwd()
  const local = localPlatform()
  assertLocalBuild(tool, request.host, request.target)
  const { command, env: toolEnv, requireStatic } = tool.build(request.target, 'local')
  const env = { ...toolEnv, ...nativeBuild().env }
  if (
    !requireStatic &&
    local === request.target.platform &&
    tool.localUsesHostLibc?.(env) !== false
  ) {
    const ldd = await execa('sh', ['-c', 'ldd --version 2>&1 | head -n 1'], { reject: false })
    const message = libcError(request.host, 'this machine', parseLibc(ldd.stdout), request.target)
    if (message) throw new Error(message)
  }
  const out = outputDir(root, request.target.platform)
  step(request, `build ${tool.binary} (${request.target.platform}) locally`)
  if (request.verbose >= Verbose.TRACE) request.logger.cmd(command)
  await execa('mkdir', ['-p', out])
  const subprocess = execa('bash', ['-c', command], {
    cwd: root,
    env: { ...env, CATAPULT_OUT: out },
    all: true,
  })
  if (request.verbose >= Verbose.DEBUG) subprocess.all?.pipe(process.stdout)
  await subprocess.catch((error: unknown) => {
    throw new Error(
      `[${request.host.name}] ${tool.name} build failed: ${failureOutput(error) || (error as Error).message}`,
      { cause: error }
    )
  })
  await checkBinary(request, `${out}/${tool.binary}`, requireStatic)
  return { out, binary: tool.binary }
}

export interface BuilderRun {
  /** Builder image, e.g. golang:1.27-bookworm. */
  image: string
  /** Isolates outputs from distinct builds for the same platform. */
  outputSubdirectory?: string
  /** Shell commands run in the project mounted on /src. They write their outputs in $CATAPULT_OUT. */
  commands: string[]
  env?: Record<string, string>
  /** Skip builder/server libc comparison when the artifact will be verified as static. */
  requireStatic?: boolean
  /** Cache volumes: name suffix to path in the container. */
  caches?: Record<string, string>
  /** Prefix of the cache volume names, e.g. go. */
  cacheName: string
}

/**
 * Runs a command in a builder image of the server platform, with the project mounted
 * on /src. Checks libc compatibility for builds that may link dynamically. Returns the local
 * directory of $CATAPULT_OUT.
 */
export async function runInBuilder(request: Request, run: BuilderRun): Promise<string> {
  const builder = await configureBuilder(request, run)
  await builder.execute([...run.commands, ...builder.ownership])
  return builder.out
}

export async function startBuilder(
  request: Request,
  run: BuilderRun,
  cwd = '/work'
): Promise<BuildContainer> {
  const builder = await configureBuilder(request, {
    ...run,
    outputSubdirectory: randomUUID(),
  })
  const { engine, args, image, out, inside, execute, ownership } = builder
  const name = `catapult-build-${randomUUID()}`
  const exec = async (command: string, directory = cwd) => {
    const workdir = posix.resolve(cwd, directory)
    await execute([command, ...ownership], ['exec', '-w', workdir, name])
  }
  const close = async () => {
    try {
      await execa(engine, ['exec', name, 'rm', '-rf', inside])
    } finally {
      await execa(engine, ['rm', '-f', name])
    }
  }
  try {
    await execa(engine, [
      ...args,
      '--detach',
      '--name',
      name,
      image,
      'sh',
      '-c',
      'exec sleep infinity',
    ])
    await execute(run.commands, ['exec', '-w', CONTAINER_ROOT, name])
  } catch (error) {
    await close().catch(() => undefined)
    throw error
  }
  return { output: out, exec, close }
}

async function configureBuilder(request: Request, run: BuilderRun) {
  const config = nativeBuild()
  const root = process.cwd()
  const engine = await localEngine(config.engine ?? 'docker', config.engine)
  const { image } = run
  const { platform } = request.target

  const probe = await execa(
    engine,
    ['run', '--rm', '--platform', platform, image, 'sh', '-c', 'ldd --version 2>&1 | head -n 1'],
    { reject: false }
  )
  if (probe.exitCode !== 0) {
    throw new Error(
      `[${request.host.name}] could not run ${image} for ${platform} with ${engine}: ${failureOutput(probe) || 'unknown error'}`
    )
  }
  if (!run.requireStatic) {
    const message = libcError(request.host, image, parseLibc(probe.stdout), request.target)
    if (message) throw new Error(message)
  }
  if (platformFromArch(process.arch) !== platform) {
    request.logger.warning(
      `building ${platform} on ${platformFromArch(process.arch)}: emulation can be slow`,
      { prefix: request.host.name }
    )
  }

  const out = join(outputDir(root, platform), run.outputSubdirectory ?? '')
  const inside = posix.join(outputDir(CONTAINER_ROOT, platform), run.outputSubdirectory ?? '')
  const env = { ...run.env, ...config.env }
  // Share the SELinux label across builds that mount the same project.
  const mountOptions = engine === 'podman' && process.platform === 'linux' ? ':z' : ''
  const args = [
    'run',
    '--rm',
    '--platform',
    platform,
    '-v',
    `${root}:${CONTAINER_ROOT}${mountOptions}`,
    '-w',
    CONTAINER_ROOT,
  ]
  for (const [name, path] of Object.entries(run.caches ?? {})) {
    args.push('-v', `catapult-${project()}-${run.cacheName}-${name}:${path}`)
  }
  for (const [name, value] of Object.entries({ ...env, CATAPULT_OUT: inside })) {
    args.push('-e', `${name}=${value}`)
  }
  // Rootless Podman and Docker Desktop map the container user to yours; Docker on
  // Linux writes as root: give the outputs back.
  const owner =
    engine === 'docker' && process.platform === 'linux' && process.getuid && process.getgid
      ? `chown -R ${process.getuid()}:${process.getgid()} ${q(inside)}`
      : ''
  if (request.verbose >= Verbose.NORMAL) {
    request.logger.log(`    Container build · ${engine} · ${image} · ${platform}`)
  }
  async function execute(commands: string[], prefix = [...args, image]): Promise<void> {
    const script = [`mkdir -p ${q(inside)}`, ...commands]
    if (request.verbose >= Verbose.TRACE) {
      for (const command of commands) request.logger.cmd(command)
    }
    const subprocess = execa(engine, [...prefix, 'sh', '-c', script.join(' &&\n')], { all: true })
    if (request.verbose >= Verbose.DEBUG) subprocess.all?.pipe(process.stdout)
    await subprocess.catch((error: unknown) => {
      throw new Error(
        `[${request.host.name}] build in ${image} failed: ${failureOutput(error) || (error as Error).message}`,
        { cause: error }
      )
    })
  }
  return { engine, args, image, out, inside, execute, ownership: owner ? [owner] : [] }
}

async function buildContainer(tool: Toolchain, request: Request): Promise<LocalBuild> {
  const config = nativeBuild()
  const { command, env, requireStatic } = tool.build(request.target, 'container')
  const out = await runInBuilder(request, {
    image: config.image ?? tool.image,
    commands: [command],
    env,
    requireStatic,
    caches: tool.containerCaches,
    cacheName: tool.name,
  })
  await checkBinary(request, `${out}/${tool.binary}`, requireStatic)
  return { out, binary: tool.binary }
}

const builds = new Map<string, Promise<LocalBuild>>()

/**
 * Builds the binary locally or in a container, once per platform whatever the number
 * of hosts sharing it.
 */
export function buildOnce(location: Exclude<BuildLocation, 'remote'>, request: Request) {
  const key = `${location}|${request.target.platform}|${request.target.glibc ?? request.target.libc}`
  let pending = builds.get(key)
  if (!pending) {
    const tool = toolchain()
    pending = location === 'local' ? buildLocal(tool, request) : buildContainer(tool, request)
    builds.set(key, pending)
  }
  return pending
}

/** Builds the binary in the release directory on the server, with caches kept in shared/. */
export async function buildRemote(
  request: Request,
  paths: { release: string; shared: string }
): Promise<void> {
  const tool = toolchain()
  const {
    command,
    env: toolEnv,
    requireStatic,
  } = tool.build(request.target, 'remote', q(bin(tool.check[0])))
  const file = posix.join(paths.release, tool.binary)
  const env = { ...toolEnv, ...nativeBuild().env }
  const caches = Object.fromEntries(
    Object.entries(tool.remoteCaches).map(([name, dir]) => [name, `${paths.shared}/.cache/${dir}`])
  )
  const exports = Object.entries({ ...env, ...caches, CATAPULT_OUT: paths.release }).map(
    ([name, value]) => `export ${name}=${q(value)}`
  )
  const script = [
    'set -e',
    ...Object.values(caches).map((dir) => `mkdir -p ${q(dir)}`),
    ...exports,
    `cd ${q(paths.release)}`,
    command,
    `test -x ${q(file)}`,
  ].join('\n')
  step(request, `build ${tool.binary} on the server`)
  const { stdout } = await ssh(request.host, script, {
    verbose: request.verbose >= Verbose.TRACE,
  }).catch((error: unknown) => {
    throw new Error(
      `[${request.host.name}] ${tool.name} build failed: ${failureOutput(error) || (error as Error).message}`,
      { cause: error }
    )
  })
  if (request.verbose >= Verbose.DEBUG && stdout.trim()) request.logger.log(stdout.trim())
  if (requireStatic) {
    await checkElf(request, file, true, async (offset, length) => {
      const { stdout: encoded } = await ssh(
        request.host,
        `set -o pipefail\n${q(bin('dd'))} if=${q(file)} bs=1 skip=${offset} count=${length} status=none | base64`
      ).catch((error: unknown) => {
        throw new Error(
          `[${request.host.name}] could not read ELF headers from ${file}: ${failureOutput(error)}`,
          { cause: error }
        )
      })
      return Buffer.from(encoded, 'base64')
    })
  }
}
