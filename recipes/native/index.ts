/**
 * Native foundation shared by the compiled-language recipes (laravel_go, laravel_rust):
 * builds a binary for the platform of the servers and delivers it to the release.
 * Internal: imported by those recipes, not a public API yet.
 */
import type {} from '../../src/types.ts'
import { posix } from 'node:path'
import { execa } from 'execa'
import { type TaskContext, task, desc, bin } from '../../index.ts'
import { Verbose } from '../../src/enums.ts'
import { q, ssh } from '../../src/utils.ts'
import { localEngine } from '../oci/engine.ts'
import { nativeBuild, toolchain } from './config.ts'
import {
  type LocalBuild,
  assertLocalBuild,
  buildOnce,
  buildRemote,
  checkBinary,
  startBuilder,
} from './build.ts'
import { buildContainerFor, registerBuildContainer } from '../../src/task/container.ts'
import { targetOf } from './target.ts'
import { upload } from './upload.ts'

declare module '../../src/types.ts' {
  interface TaskRegistry {
    'native:check': true
    'deploy:prepare_build': true
    'native:build': true
    'native:upload': true
  }
}

function verbosity(config: TaskContext['config']): number {
  return config.verbose ?? Verbose.SILENT
}

const built = new Map<string, Promise<LocalBuild>>()

desc('Checks the native build configuration and the platform of the server')
task('native:check', async ({ host, config, logger }: TaskContext) => {
  const tool = toolchain()
  const { location, engine } = nativeBuild()
  const target = await targetOf(host)
  const [compiler, ...args] = tool.check
  if (location === 'remote') {
    const executable = bin(compiler)
    const command = [executable, ...args].map(q).join(' ')
    const result = await ssh(host, `${command} >/dev/null 2>&1 && echo yes || echo no`)
    if (result.stdout.trim() !== 'yes') {
      throw new Error(
        `[${host.name}] ${tool.name} is not installed on the server (\`${[executable, ...args].join(' ')}\` failed)`
      )
    }
  } else if (location === 'local') {
    // Before the assets and the build: fail fast when the binary could not run.
    assertLocalBuild(tool, host, target)
    const result = await execa(compiler, args, { reject: false })
    if (result.exitCode !== 0)
      throw new Error(
        `${tool.name} is not installed on this machine (\`${tool.check.join(' ')}\` failed)`
      )
  } else {
    await localEngine(engine ?? 'docker', engine)
  }
  if (verbosity(config) >= Verbose.NORMAL) {
    const libc = target.glibc ? `glibc ${target.glibc}` : target.libc
    logger.step(host.name, `${target.platform}, ${libc}, ${location} build`)
  }
})

desc('Prepares the native build container')
task('deploy:prepare_build', async (ctx: TaskContext) => {
  const config = nativeBuild()
  if (config.location !== 'container' || buildContainerFor(ctx)) return
  const tool = toolchain()
  const target = await targetOf(ctx.host)
  const { env, requireStatic } = tool.build(target, 'container')
  const session = await startBuilder(
    { host: ctx.host, target, logger: ctx.logger, verbose: verbosity(ctx.config) },
    {
      image: config.image ?? tool.image,
      commands: [
        'mkdir -p /work',
        "tar -C /src --exclude='./.catapult' --exclude='./node_modules' -cf - . | tar -C /work -xf -",
      ],
      env,
      requireStatic,
      caches: tool.containerCaches,
      cacheName: tool.name,
    }
  )
  registerBuildContainer(ctx, session)
})

desc('Builds the binary for the platform of the server')
task('native:build', async ({ host, config, logger, release, paths }: TaskContext) => {
  const { location } = nativeBuild()
  const request = { host, target: await targetOf(host), logger, verbose: verbosity(config) }
  if (location === 'remote') {
    await buildRemote(request, paths)
    return
  }
  const session = buildContainerFor({ host, release })
  if (session) {
    await session.exec(toolchain().build(request.target, 'container').command)
    return
  }
  built.set(`${host.name}|${release}`, buildOnce(location, request))
  await built.get(`${host.name}|${release}`)
})

desc('Uploads the locally built binary and its files to the release')
task('native:upload', async ({ host, config, logger, release, paths }: TaskContext) => {
  const { location, static: staticBuild } = nativeBuild()
  if (location === 'remote') return
  const session = buildContainerFor({ host, release })
  const { binary, files = [], optionalFiles = [] } = toolchain()
  if (session) {
    await checkBinary(
      { host, target: await targetOf(host), logger, verbose: verbosity(config) },
      `${session.output}/${binary}`,
      staticBuild === true
    )
    for (const file of [...files, ...optionalFiles]) {
      const copy = `mkdir -p "$CATAPULT_OUT"/${q(posix.dirname(file))} && cp -a ${q(file)} "$CATAPULT_OUT"/${q(file)}`
      await session.exec(files.includes(file) ? copy : `if [ -e ${q(file)} ]; then ${copy}; fi`)
    }
    await upload(
      host,
      { out: session.output, binary },
      files,
      optionalFiles,
      paths.release,
      logger,
      verbosity(config),
      session.output
    )
    return
  }
  const pending = built.get(`${host.name}|${release}`)
  if (!pending) throw new Error('native:build must run before native:upload')
  await upload(host, await pending, files, optionalFiles, paths.release, logger, verbosity(config))
})
