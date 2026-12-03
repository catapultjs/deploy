/**
 * Builds of Node.js applications in a container of the server platform, so that native
 * modules (sharp, bcrypt, better-sqlite3) are compiled for the server. Internal to the
 * Node.js recipes.
 */
import type { Host } from '../../src/types.ts'
import type { CatapultLogger } from '../../src/logger.ts'
import { q } from '../../src/utils.ts'
import { nativeBuild } from '../native/config.ts'
import { runInBuilder } from '../native/build.ts'
import { targetOf } from '../native/target.ts'
import { serverNodeVersion } from './engines.ts'

export interface PackageCommands {
  install: string
  installProd: string
  exec(command: string): string
}

/** Commands of a package manager, run as is in the builder image. */
export function packageCommands(manager = 'npm'): PackageCommands {
  switch (manager) {
    case 'pnpm':
      return {
        install: 'pnpm install --frozen-lockfile',
        installProd: 'pnpm install --frozen-lockfile --prod',
        exec: (command) => `pnpm exec ${command}`,
      }
    case 'yarn':
      return {
        install: 'yarn install --frozen-lockfile',
        installProd: 'yarn install --frozen-lockfile --production',
        exec: (command) => `yarn exec ${command}`,
      }
    case 'bun':
      return {
        install: 'bun install --frozen-lockfile',
        installProd: 'bun install --frozen-lockfile --production',
        exec: (command) => `bun x ${command}`,
      }
    default:
      return {
        install: 'npm ci',
        installProd: 'npm ci --omit=dev',
        exec: (command) => `npm exec -- ${command}`,
      }
  }
}

/** Major version of Node.js on the server: native modules are built for it. */
export async function nodeMajor(host: Host): Promise<string> {
  const version = await serverNodeVersion(host)
  return version.split('.')[0]
}

interface NodeBuild {
  host: Host
  logger: CatapultLogger
  verbose: number
  /** Recipe name, used for cache volumes and messages. */
  name: string
  /** Shell commands run in /work, a copy of the project. They copy their results to $CATAPULT_OUT. */
  script: string
  /** Paths of the project left out of the copy, e.g. node_modules and build outputs. */
  exclude: string[]
}

const builds = new Map<string, Promise<string>>()

/**
 * Runs `script` in `node:<server major>-bookworm` (or `build.image`) on a copy of the
 * project, once per platform and Node.js version. Your node_modules and build outputs
 * are left untouched. Returns the local directory of $CATAPULT_OUT.
 */
export async function nodeContainerBuild(build: NodeBuild): Promise<string> {
  const target = await targetOf(build.host)
  const image = nativeBuild().image ?? `node:${await nodeMajor(build.host)}-bookworm`
  const key = `${build.name}|${target.platform}|${image}`
  let pending = builds.get(key)
  if (!pending) {
    const excludes = ['node_modules', '.catapult', ...build.exclude]
      .map((path) => `--exclude=${q(`./${path}`)}`)
      .join(' ')
    const command = [
      'rm -rf /work && mkdir -p /work',
      `tar -C /src ${excludes} -cf - . | tar -C /work -xf -`,
      'cd /work',
      // pnpm and yarn come with corepack.
      '(corepack enable >/dev/null 2>&1 || true)',
      'rm -rf "$CATAPULT_OUT" && mkdir -p "$CATAPULT_OUT"',
      build.script,
    ].join(' && ')
    pending = runInBuilder(
      { host: build.host, target, logger: build.logger, verbose: build.verbose },
      {
        image,
        command,
        caches: { npm: '/root/.npm' },
        cacheName: build.name,
        label: build.name,
      }
    )
    builds.set(key, pending)
  }
  return pending
}
