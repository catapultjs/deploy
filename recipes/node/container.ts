/**
 * Builds of Node.js applications in a container of the server platform, so that native
 * modules (sharp, bcrypt, better-sqlite3) are compiled for the server. Internal to the
 * Node.js recipes.
 */
import { createHash } from 'node:crypto'
import type { Host } from '../../src/types.ts'
import type { CatapultLogger } from '../../src/logger.ts'
import { q } from '../../src/utils.ts'
import { nativeBuild } from '../native/config.ts'
import { registerBuildContainer } from '../../src/task/container.ts'
import type { TaskContext } from '../../src/task.ts'
import { posix } from 'node:path'
import { runInBuilder, startBuilder } from '../native/build.ts'
import { targetOf } from '../native/target.ts'
import { serverNodeVersion } from './engines.ts'

/**
 * `build.env` as a shell line exporting the variables, for the install and build
 * commands run on the server. Empty without variables.
 */
export function buildExports(): string {
  const entries = Object.entries(nativeBuild().env ?? {})
  if (!entries.length) return ''
  return `export ${entries.map(([name, value]) => `${name}=${q(value)}`).join(' ')}`
}

/** Major version of Node.js on the server: native modules are built for it. */
export async function nodeMajor(host: Host): Promise<string> {
  const version = await serverNodeVersion(host)
  return version.split('.')[0]
}

interface NodeBuild {
  release: string
  host: Host
  logger: CatapultLogger
  verbose: number
  /** Recipe name, used for cache volumes and messages. */
  name: string
  /** Shell commands run in /work, a copy of the project. They copy their results to $CATAPULT_OUT. */
  script: string[]
  /** Paths of the project left out of the copy, e.g. node_modules and build outputs. */
  exclude: string[]
}

/** Share artifacts between hosts of one release and discard them on the next run. */
export function createBuildCache() {
  let release: string | undefined
  let builds = new Map<string, Promise<string>>()
  return (nextRelease: string) => {
    if (release !== nextRelease) {
      release = nextRelease
      builds = new Map()
    }
    return builds
  }
}

const buildCache = createBuildCache()

/**
 * Runs `script` in `node:<server major>-bookworm` (or `build.image`) on a copy of the
 * project, once per platform and Node.js version. Your node_modules and build outputs
 * are left untouched. Returns the local directory of $CATAPULT_OUT.
 */
export async function nodeContainerBuild(build: NodeBuild): Promise<string> {
  const target = await targetOf(build.host)
  const image = nativeBuild().image ?? `node:${await nodeMajor(build.host)}-bookworm`
  const key = JSON.stringify([build.name, target.platform, target.libc, target.glibc, image])
  const builds = buildCache(build.release)
  let pending = builds.get(key)
  if (!pending) {
    const command = [
      ...workspace(build.exclude),
      'rm -rf "$CATAPULT_OUT"',
      'mkdir -p "$CATAPULT_OUT"',
      ...build.script,
    ]
    pending = runInBuilder(
      { host: build.host, target, logger: build.logger, verbose: build.verbose },
      {
        image,
        outputSubdirectory: `${build.name}-${createHash('sha256').update(key).digest('hex')}`,
        commands: command,
        caches: { npm: '/root/.npm' },
        cacheName: build.name,
      }
    )
    builds.set(key, pending)
    pending.catch(() => builds.delete(key))
  }
  return pending
}

function workspace(exclude: string[]): string[] {
  const excludes = ['node_modules', '.catapult', ...exclude]
    .map((path) => `--exclude=${q(`./${path}`)}`)
    .join(' ')
  return [
    'rm -rf /work',
    'mkdir -p /work',
    `tar -C /src ${excludes} -cf - . | tar -C /work -xf -`,
    'cd /work',
    '(corepack enable >/dev/null 2>&1 || true)',
  ]
}

export async function prepareNodeContainer(
  ctx: TaskContext,
  name: string,
  app: string,
  exclude: string[],
  install: string
): Promise<void> {
  const target = await targetOf(ctx.host)
  const image = nativeBuild().image ?? `node:${await nodeMajor(ctx.host)}-bookworm`
  const session = await startBuilder(
    { host: ctx.host, target, logger: ctx.logger, verbose: ctx.config.verbose ?? 0 },
    {
      image,
      commands: [...workspace(exclude), install],
      caches: { npm: '/root/.npm' },
      cacheName: name,
    },
    posix.join('/work', app)
  )
  registerBuildContainer(ctx, session)
}
