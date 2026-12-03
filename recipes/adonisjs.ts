import type {} from '../src/types.ts'
import { existsSync } from 'node:fs'
import { copyFile, mkdir } from 'node:fs/promises'
import { join, posix, relative, resolve, sep } from 'node:path'
import {
  type TaskContext,
  task,
  desc,
  cd,
  run,
  after,
  before,
  inPipeline,
  alternateBefore,
  omitByDefault,
  getPipeline,
  bin,
  get,
  set,
  local,
  upload,
  pmInstall,
  pmInstallProd,
  pmCommands,
  linkSharedPaths,
} from '../index.ts'
import { getPackageLockFileName, q } from '../src/utils.ts'
import { nativeBuild } from './native/config.ts'
import { buildContainerFor, hasBuildScope } from '../src/task/container.ts'
import {
  buildExports,
  createBuildCache,
  nodeContainerBuild,
  prepareNodeContainer,
} from './node/container.ts'
import { checkNodeRequirements } from './node/engines.ts'

declare module '../src/types.ts' {
  interface TaskRegistry {
    'adonisjs:build:shared': true
    'ace:migration:run': true
    'ace:migration:rollback': true
    'ace:migration:status': true
    'ace:list:routes': true
    'adonisjs:prepare': true
    'deploy:prepare_build': true
  }
}

set('writable_dirs', ['storage', 'logs', 'tmp'])
set('shared_dirs', ['storage', 'logs', 'tmp'])
set('shared_files', ['.env'])
set('adonisjs_path', '')

const ace =
  (command: string, options: string[] = []) =>
  () => {
    const adonisjsPath = get<string>('adonisjs_path')
    cd(`{{release_path}}/${adonisjsPath}`)
    run(`${bin('node')} ace ${command} ${options.join(' ')}`)
  }

/** Exports build.env before the commands of a server build. */
function exportBuildEnv(): void {
  const exports = buildExports()
  if (exports) run(exports)
}

desc('Installs dependencies in the release, with build.env')
task('deploy:install', () => {
  exportBuildEnv()
  cd('{{release_path}}')
  run(pmInstall())
})

desc('Builds the AdonisJS application')
task('deploy:build', async () => {
  const adonisjsPath = get<string>('adonisjs_path')
  exportBuildEnv()
  cd(`{{release_path}}/${adonisjsPath}`)
  run(`${bin('node')} ace build`)
  run(`mkdir ./build/tmp`)

  linkSharedPaths(`{{release_path}}/${adonisjsPath}/build`)
})

desc('Adds shared paths to the build directory')
task('adonisjs:build:shared', () => {
  const adonisjsPath = get<string>('adonisjs_path')
  run(`mkdir ./build/tmp`)
  linkSharedPaths(`{{builder_path}}/${adonisjsPath}/build`)
})

desc('Runs database migrations')
task('ace:migration:run', ace('migration:run', ['--force']))

desc('Rolls back database migrations')
task('ace:migration:rollback', ace('migration:rollback'))

desc('Shows the status of database migrations')
task('ace:migration:status', ace('migration:status'))

desc('Lists all routes')
task('ace:list:routes', ace('list:routes'))

desc('Generates a new application key')
task('ace:generate:key', ace('generate:key'))

// ---------------------------------------------------------------------------
// Build output prepared locally or in a container
// ---------------------------------------------------------------------------

/** Files the production install needs next to the build output. */
const INSTALL_FILES = [
  'package.json',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
  'pnpm-workspace.yaml',
  '.npmrc',
  'ecosystem.config.cjs',
]

/** Set by recipes/adonisjs_local: production dependencies installed on the server. */
let serverInstall = false

async function buildLocally(ctx: TaskContext): Promise<string> {
  const adonisjsPath = get<string>('adonisjs_path', '')
  const cwd = adonisjsPath || process.cwd()

  const env = nativeBuild().env
  await local('node ace build', { cwd, env })

  // Node.js copies rather than cp: the local shell may be cmd.exe on Windows.
  const build = resolve(cwd, 'build')
  const lockFile = await getPackageLockFileName(cwd)
  const optional = ['pnpm-workspace.yaml', '.npmrc', 'ecosystem.config.cjs']
  await copyFile(resolve(cwd, 'package.json'), join(build, 'package.json'))
  for (const file of [...(lockFile ? [lockFile] : []), ...optional]) {
    if (existsSync(resolve(cwd, file))) await copyFile(resolve(cwd, file), join(build, file))
  }
  await mkdir(join(build, 'tmp'), { recursive: true })
  // Production dependencies installed here: the server only needs Node.js. Native
  // modules then match this machine, use build.location "container" otherwise.
  if (!serverInstall) {
    await local(pmCommands(ctx.config.packageManager ?? 'npm').installProd, { cwd: build, env })
  }
  return build
}

/**
 * Builds in a Node.js image of the server platform, then installs the production
 * dependencies in the build output: native modules match the server, which only needs
 * Node.js to run the application.
 */
function containerApp(): string {
  const app = relative(process.cwd(), resolve(get<string>('adonisjs_path', ''))) || '.'
  if (app.startsWith('..'))
    throw new Error('adonisjs_path must be inside the project to build in a container')
  return app.split(sep).join('/')
}

desc('Prepares the build container and installs build dependencies')
async function prepareContainer(ctx: TaskContext): Promise<void> {
  if (nativeBuild().location !== 'container' || buildContainerFor(ctx)) return
  const app = containerApp()
  const commands = pmCommands(ctx.config.packageManager ?? 'npm')
  await prepareNodeContainer(ctx, 'adonisjs', app, [posix.join(app, 'build')], commands.install)
}
task('deploy:prepare_build', prepareContainer)

async function buildInContainer(ctx: TaskContext): Promise<string> {
  const app = containerApp()
  const commands = pmCommands(ctx.config.packageManager ?? 'npm')
  const script = [
    'node ace build',
    `for file in ${INSTALL_FILES.join(' ')}; do if [ -f "$file" ]; then cp "$file" build/; fi; done`,
    'mkdir -p build/tmp',
    'cd build',
    commands.installProd,
  ]
  const session = buildContainerFor(ctx)
  if (session) {
    await session.exec(script.join(' &&\n'))
    return session.output
  }
  const out = await nodeContainerBuild({
    release: ctx.release,
    host: ctx.host,
    logger: ctx.logger,
    verbose: ctx.config.verbose ?? 0,
    name: 'adonisjs',
    exclude: [posix.join(app, 'build')],
    script: [commands.install, `cd ${q(app)}`, ...script, 'cp -a . "$CATAPULT_OUT/"'],
  })
  return out
}

const buildCache = createBuildCache()

/** Local directory uploaded by a local build: source_path, else the build output. */
function localSource(): string {
  const adonisjsPath = get<string>('adonisjs_path', '').replace(/\/?$/, '')
  const configured = get<string>(
    'source_path',
    adonisjsPath ? `${adonisjsPath}/build/.` : './build/.'
  )
  return configured.endsWith('/.') ? configured : `${configured.replace(/\/+$/, '')}/.`
}

/** Build output to deliver to a host: built once locally, or per platform in a container. */
export function artifact(ctx: TaskContext): Promise<string> {
  const artifacts = buildCache(ctx.release)
  const location = nativeBuild().location
  const key = location === 'container' ? ctx.host.name : 'local'
  let pending = artifacts.get(key)
  if (!pending) {
    pending = location === 'container' ? buildInContainer(ctx) : buildLocally(ctx)
    artifacts.set(key, pending)
    pending.catch(() => artifacts.delete(key))
  }
  return pending
}

/**
 * Replaces the server build steps with the prepared ones: deploy:build builds the
 * output with its production dependencies, deploy:update_code uploads it. With
 * `serverInstall` (recipes/adonisjs_local), a local build leaves the production
 * dependencies to deploy:install, on the server.
 */
export function usePreparedTasks(options: { serverInstall?: boolean } = {}): void {
  serverInstall = options.serverInstall ?? false
  desc('Builds the AdonisJS application locally or in a container')
  task('deploy:build', async (ctx: TaskContext) => {
    await artifact(ctx)
  })
  desc('Uploads the AdonisJS build output')
  task('deploy:update_code', async (ctx: TaskContext) => {
    if (nativeBuild().location === 'container') {
      const output = await artifact(ctx)
      const session = buildContainerFor(ctx)
      if (session) await session.exec('cp -a build/. "$CATAPULT_OUT/"')
      await upload(`${output}/.`, ctx.paths.release)
      return
    }
    // A local build uploads source_path (the build output by default), built by this
    // deployment or by a previous one when deploy:update_code runs alone.
    await buildCache(ctx.release).get('local')
    await upload(localSource(), ctx.paths.release)
  })
  desc('Installs production dependencies in the release, with recipes/adonisjs_local only')
  task('deploy:install', () => {
    if (!serverInstall || nativeBuild().location === 'container') return
    exportBuildEnv()
    cd('{{release_path}}')
    run(pmInstallProd())
  })
}

desc('Checks the server Node.js version and prepares the application build')
task('adonisjs:prepare', async (ctx: TaskContext) => {
  await checkNodeRequirements(ctx.host, ctx.logger, resolve(get<string>('adonisjs_path', '')), [
    '@adonisjs/core',
  ])
  if (nativeBuild().location === 'remote') return
  // Registered at run time: with a server build, deploy:update_code stays the one of
  // the core, git or rsync recipe.
  usePreparedTasks()
  if (
    nativeBuild().location === 'container' &&
    (hasBuildScope(ctx) || inPipeline('deploy:prepare_build'))
  ) {
    const pipeline = getPipeline()
    const prepare = pipeline.indexOf('deploy:prepare_build')
    const build = pipeline.indexOf('deploy:build')
    const uploadIndex = pipeline.indexOf('deploy:update_code')
    if (!(prepare < build && build >= 0 && build < uploadIndex)) {
      throw new Error('container builds require deploy:build before deploy:update_code')
    }
    if (prepare === -1) await prepareContainer(ctx)
  } else {
    await artifact(ctx)
  }
})

before('deploy:lock', 'adonisjs:prepare')
after('deploy:update_code', 'deploy:install')
omitByDefault('deploy:install', () => nativeBuild().location === 'container')
after('deploy:shared', 'deploy:build')
alternateBefore('deploy:update_code', 'deploy:build', () => nativeBuild().location === 'container')
before('deploy:publish', 'ace:migration:run')
