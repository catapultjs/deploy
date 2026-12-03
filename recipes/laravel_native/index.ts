/**
 * Shared steps of the compiled Laravel frameworks (Laravel Go, Laravel Rust): frontend
 * assets, environment checks, migrations run by the application binary, and the
 * deployment pipeline. Internal: imported by laravel_go and laravel_rust.
 */
import type {} from '../../src/types.ts'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { execa } from 'execa'
import { type TaskContext, task, desc, get, set, initPipeline } from '../../index.ts'
import { Verbose } from '../../src/enums.ts'
import { q, ssh } from '../../src/utils.ts'
import { runTask } from '../../src/task.ts'
import '../deploy/lock.ts'
import '../deploy/release.ts'
import '../deploy/update_code.ts'
import '../deploy/shared.ts'
import '../deploy/publish.ts'
import '../deploy/log_revision.ts'
import '../deploy/healthcheck.ts'
import '../deploy/cleanup.ts'
import '../native/index.ts'
import { nativeBuild, toolchain } from '../native/config.ts'
import { failureOutput } from '../oci/output.ts'

declare module '../../src/types.ts' {
  interface TaskRegistry {
    'laravel:check': true
    'laravel:code': true
    'laravel:assets': true
    'laravel:migrate': true
  }
}

set('shared_files', ['.env'])
set('shared_dirs', ['storage'])

function verbosity(config: TaskContext['config']): number {
  return config.verbose ?? Verbose.SILENT
}

/** `true` (default), `false`, or the name of the only host running migrations. */
function migrateSetting(): boolean | string {
  const value = get<boolean | string>('laravel_migrate', true)
  if (typeof value !== 'boolean' && (typeof value !== 'string' || !value)) {
    throw new Error('laravel_migrate must be true, false or a host name')
  }
  return value
}

function assetsEnabled(): boolean {
  const value = get<boolean>('laravel_assets', true)
  if (typeof value !== 'boolean') throw new Error('laravel_assets must be a boolean')
  return value
}

/** Install and build commands of the configured package manager, run as is locally. */
function assetCommands(config: TaskContext['config']): string {
  const manager = config.packageManager ?? 'npm'
  const install = manager === 'npm' ? 'npm ci' : `${manager} install --frozen-lockfile`
  return `${install} && ${manager} run build`
}

/** Files delivered next to the binary: the given ones, plus the Inertia SSR bundle when built. */
export function deliveredFiles(files: string[]): string[] {
  return existsSync(join(process.cwd(), 'bootstrap', 'ssr')) ? [...files, 'bootstrap/ssr'] : files
}

let localAssets: Promise<void> | null = null

desc('Checks the shared environment file of the server')
task('laravel:check', async ({ host, logger, paths }: TaskContext) => {
  migrateSetting()
  assetsEnabled()
  const env = `${paths.shared}/.env`
  const { stdout } = await ssh(
    host,
    `set +e
[ -f ${q(env)} ] || { echo missing; exit 0; }
grep -Eq '^APP_KEY=.+' ${q(env)} && echo key || echo nokey
grep -E '^APP_ENV=' ${q(env)} | tail -n 1`
  )
  if (stdout.includes('missing')) {
    throw new Error(
      `[${host.name}] ${env} not found: create it with the production settings (APP_KEY, APP_URL, DATABASE_URL)`
    )
  }
  if (stdout.includes('nokey')) {
    throw new Error(
      `[${host.name}] APP_KEY is not set in ${env}: generate one with \`<binary> key:generate --show\``
    )
  }
  const appEnv = /APP_ENV=["']?(\w+)/.exec(stdout)?.[1]
  if (appEnv && appEnv !== 'production') {
    logger.warning(`APP_ENV is ${appEnv} in ${env}`, { prefix: host.name })
  }
})

desc('Delivers the source code when the binary is built on the server')
task('laravel:code', async (ctx: TaskContext) => {
  if (nativeBuild().location !== 'remote') return
  await runTask(
    'deploy:update_code',
    { release: ctx.release, config: ctx.config, hooks: {} },
    ctx.host
  )
})

desc('Builds the frontend assets: locally, or in the release when building on the server')
task('laravel:assets', async ({ host, config, logger, paths }: TaskContext) => {
  if (!assetsEnabled()) return
  const commands = assetCommands(config)
  const verbose = verbosity(config)
  if (nativeBuild().location === 'remote') {
    if (verbose >= Verbose.NORMAL) logger.step(host.name, 'build assets on the server')
    await ssh(host, `set -e\ncd ${q(paths.release)}\n${commands}`).catch((error: unknown) => {
      throw new Error(
        `[${host.name}] asset build failed: ${failureOutput(error) || (error as Error).message}`,
        { cause: error }
      )
    })
    return
  }
  // Static output, identical for every platform: built once on this machine.
  localAssets ??= (async () => {
    if (verbose >= Verbose.NORMAL) logger.step(host.name, `build assets locally (${commands})`)
    await execa('bash', ['-c', commands], { cwd: process.cwd(), all: true }).catch(
      (error: unknown) => {
        throw new Error(`asset build failed: ${failureOutput(error) || (error as Error).message}`, {
          cause: error,
        })
      }
    )
  })()
  await localAssets
})

desc('Runs the database migrations of the release before publication')
task('laravel:migrate', async ({ host, config, logger, paths }: TaskContext) => {
  const setting = migrateSetting()
  if (setting === false || (typeof setting === 'string' && setting !== host.name)) return
  const binary = toolchain().binary
  if (verbosity(config) >= Verbose.NORMAL) logger.step(host.name, `${binary} migrate --force`)
  const { stdout } = await ssh(
    host,
    `set -e\ncd ${q(paths.release)}\n./${binary} migrate --force 2>&1`
  ).catch((error: unknown) => {
    throw new Error(
      `[${host.name}] migrations failed: ${failureOutput(error) || (error as Error).message}`,
      { cause: error }
    )
  })
  if (verbosity(config) >= Verbose.NORMAL && stdout.trim()) logger.log(stdout.trim())
})

initPipeline([
  'deploy:lock',
  'native:check',
  'laravel:check',
  'deploy:release',
  'laravel:code',
  'deploy:shared',
  'laravel:assets',
  'deploy:prepare_build',
  'native:build',
  'native:upload',
  'laravel:migrate',
  'deploy:publish',
  'deploy:log_revision',
  'deploy:healthcheck',
  'deploy:cleanup',
  'deploy:unlock',
])
