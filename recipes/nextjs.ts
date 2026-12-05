/**
 * TYPE: remote-build
 * DESCRIPTION:
 * Builds and deploys a Next.js app: on the server (default), or as a standalone server
 * built locally or in a local container of the server platform (build.location).
 */
import { access, cp, mkdir } from 'node:fs/promises'
import { dirname, join, posix, relative, resolve, sep } from 'node:path'
import {
  type TaskContext,
  task,
  desc,
  run,
  get,
  set,
  cd,
  after,
  before,
  inPipeline,
  alternateBefore,
  omitByDefault,
  getPipeline,
  local,
  upload,
  pmExec,
  pmInstall,
  pmCommands,
} from '../index.ts'
import { q } from '../src/utils.ts'
import { nativeBuild } from './native/config.ts'
import { buildContainerFor, hasBuildScope } from '../src/task/container.ts'
import {
  buildExports,
  createBuildCache,
  nodeContainerBuild,
  prepareNodeContainer,
} from './node/container.ts'
import { checkNodeRequirements } from './node/engines.ts'
import { buildStaticSite, staticSiteBuild } from './node/static.ts'

declare module '../src/types.ts' {
  interface TaskRegistry {
    'nextjs:prepare': true
    'deploy:prepare_build': true
  }
}

set('shared_files', ['.env'])
set('nextjs_path', get('source_path', ''))
set('nextjs_out_path', '.next/standalone/')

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

desc('Builds the Next.js app')
task('deploy:build', async (ctx: TaskContext) => {
  const nextjsPath = get<string>('nextjs_path')
  if (staticSiteBuild()) {
    return buildStaticSite(ctx, 'next build', nextjsPath, 'out')
  }
  exportBuildEnv()
  cd(`{{release_path}}/${nextjsPath}`)
  run(`${pmExec('next')} build`)

  const nextjsOutPath = get<string>('nextjs_out_path')
  run(`
    if [ -d {{release_path}}/${nextjsOutPath} ]; then
      ln -sfn {{release_path}}/public {{release_path}}/${nextjsOutPath}
      ln -sfn {{release_path}}/.next/static {{release_path}}/${nextjsOutPath}.next/
    fi
  `)
})

// ---------------------------------------------------------------------------
// Standalone server built locally or in a container
// ---------------------------------------------------------------------------

function standalone(cwd: string): string {
  return resolve(cwd, get<string>('nextjs_out_path', '.next/standalone/'))
}

/**
 * Completes the standalone output of a built app (`cwd`): static assets, public files
 * and the PM2 ecosystem file, next to the server.
 */
async function assemble(cwd: string): Promise<string> {
  const output = standalone(cwd)
  const server = resolve(output, get<string>('nextjs_server_path', 'server.js'))
  if (!server.startsWith(output + '/'))
    throw new Error('nextjs_server_path must stay inside the standalone output')
  try {
    await access(server)
  } catch {
    throw new Error(
      `Next.js standalone server missing at ${server}; enable output: 'standalone' and check nextjs_out_path / nextjs_server_path`
    )
  }
  try {
    await access(join(cwd, 'ecosystem.config.cjs'))
    await cp(join(cwd, 'ecosystem.config.cjs'), join(output, 'ecosystem.config.cjs'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  const runtime = dirname(server)
  await mkdir(join(runtime, '.next'), { recursive: true })
  await cp(join(cwd, '.next/static'), join(runtime, '.next/static'), { recursive: true })
  try {
    await access(join(cwd, 'public'))
    await cp(join(cwd, 'public'), join(runtime, 'public'), { recursive: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  return output
}

async function buildLocally(): Promise<string> {
  const cwd = resolve(get<string>('nextjs_path', ''))
  await local(pmExec('next build'), { cwd, env: nativeBuild().env })
  return assemble(cwd)
}

/** Builds in a Node.js image of the server platform: native modules match the server. */
function containerApp(): string {
  const app = relative(process.cwd(), resolve(get<string>('nextjs_path', ''))) || '.'
  if (app.startsWith('..'))
    throw new Error('nextjs_path must be inside the project to build in a container')
  return app.split(sep).join('/')
}

desc('Prepares the build container and installs build dependencies')
async function prepareContainer(ctx: TaskContext): Promise<void> {
  if (nativeBuild().location !== 'container' || buildContainerFor(ctx)) return
  const app = containerApp()
  const commands = pmCommands(ctx.config.packageManager ?? 'npm')
  await prepareNodeContainer(ctx, 'nextjs', app, [posix.join(app, '.next')], commands.install)
}
task('deploy:prepare_build', prepareContainer)

async function buildInContainer(ctx: TaskContext): Promise<string> {
  const app = containerApp()
  const commands = pmCommands(ctx.config.packageManager ?? 'npm')
  const script = [
    commands.exec('next build'),
    'mkdir -p "$CATAPULT_OUT/app"',
    'cp -a .next "$CATAPULT_OUT/app/.next"',
    'if [ -d public ]; then cp -a public "$CATAPULT_OUT/app/"; fi',
    'if [ -f ecosystem.config.cjs ]; then cp ecosystem.config.cjs "$CATAPULT_OUT/app/"; fi',
  ]
  const session = buildContainerFor(ctx)
  if (session) {
    await session.exec(script.join(' &&\n'))
    const exportedApp = join(session.output, 'app')
    const path = relative(exportedApp, standalone(exportedApp)).split(sep).join('/')
    if (!path || path === '..' || path.startsWith('../')) {
      throw new Error('nextjs_out_path must be inside the project app directory')
    }
    const output = await assemble(exportedApp)
    await session.exec(`cp -a "$CATAPULT_OUT/app"/${q(path)}/. ${q(path)}/`)
    return output
  }
  const out = await nodeContainerBuild({
    release: ctx.release,
    host: ctx.host,
    logger: ctx.logger,
    verbose: ctx.config.verbose ?? 0,
    name: 'nextjs',
    exclude: [posix.join(app, '.next')],
    script: [commands.install, `cd ${q(app)}`, ...script],
  })
  return assemble(join(out, 'app'))
}

const buildCache = createBuildCache()

/** Standalone output to deliver to a host: built once locally, or per platform in a container. */
export function artifact(ctx: TaskContext): Promise<string> {
  const artifacts = buildCache(ctx.release)
  const location = nativeBuild().location
  const key = location === 'container' ? ctx.host.name : 'local'
  let pending = artifacts.get(key)
  if (!pending) {
    pending = location === 'container' ? buildInContainer(ctx) : buildLocally()
    artifacts.set(key, pending)
    pending.catch(() => artifacts.delete(key))
  }
  return pending
}

/**
 * Output built by this deployment, or the existing local output when deploy:update_code
 * runs alone (a previous local build).
 */
async function builtArtifact(ctx: TaskContext): Promise<string> {
  const location = nativeBuild().location
  const pending = buildCache(ctx.release).get(location === 'container' ? ctx.host.name : 'local')
  if (pending) return pending
  if (location === 'container') return artifact(ctx)
  return standalone(resolve(get<string>('nextjs_path', '')))
}

let archiveWarned = false

/** Uploads the standalone output to the release, as one tar stream (core upload). */
async function deliver(ctx: TaskContext, output: string): Promise<void> {
  if (get<boolean>('nextjs_upload_archive', false) && !archiveWarned) {
    archiveWarned = true
    ctx.logger.warning(
      'nextjs_upload_archive is deprecated and ignored: the standalone output is already sent as one compressed stream'
    )
  }
  await upload(`${output}/.`, ctx.paths.release)
}

/**
 * Replaces the server build steps with the standalone ones: deploy:build builds the
 * artifact, deploy:update_code uploads it, deploy:install has nothing left to install.
 */
export function useStandaloneTasks(): void {
  desc('Builds the Next.js standalone server locally or in a container')
  task('deploy:build', async (ctx: TaskContext) => {
    await artifact(ctx)
  })
  desc('Uploads the Next.js standalone server')
  task('deploy:update_code', async (ctx: TaskContext) => {
    const output = await builtArtifact(ctx)
    const session = buildContainerFor(ctx)
    if (session) {
      const path = relative(join(session.output, 'app'), output).split(sep).join('/')
      await session.exec(
        `rm -rf "$CATAPULT_OUT/app"/${q(path)} && cp -a ${q(path)} "$CATAPULT_OUT/app"/${q(path)}`
      )
    }
    await deliver(ctx, output)
  })
  desc('Nothing to install: the standalone server includes its dependencies')
  task('deploy:install', () => {})
}

desc('Checks the server Node.js version and prepares the standalone build')
task('nextjs:prepare', async (ctx: TaskContext) => {
  if (staticSiteBuild()) return
  await checkNodeRequirements(ctx.host, ctx.logger, resolve(get<string>('nextjs_path', '')), [
    'next',
  ])
  if (nativeBuild().location === 'remote') return
  // Registered at run time: with a server build, deploy:update_code stays the one of
  // the core, git or rsync recipe.
  useStandaloneTasks()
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

before('deploy:lock', 'nextjs:prepare')
after('deploy:update_code', 'deploy:install')
after('deploy:shared', 'deploy:build')
alternateBefore('deploy:update_code', 'deploy:build', () => nativeBuild().location === 'container')
alternateBefore('deploy:lock', 'deploy:build', staticSiteBuild)
omitByDefault('nextjs:prepare', staticSiteBuild)
omitByDefault('deploy:install', staticSiteBuild)
omitByDefault('deploy:shared', staticSiteBuild)
