import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { inPipeline, local, pmCommands, task, upload, type TaskContext } from '../../index.ts'
import { nativeBuild } from '../native/config.ts'

/** Static site export is currently supported on the local build machine. */
export function staticSiteBuild(staticOnly = false): boolean {
  const { location, static: enabled } = nativeBuild()
  if (enabled && location !== 'local') {
    throw new Error('static site builds require build.location "local"')
  }
  if (staticOnly && location !== 'remote' && !enabled) {
    throw new Error(
      'this recipe requires build.location "remote" or a local build with static: true'
    )
  }
  return enabled === true
}

/** Generate a site and register its public output as the release artifact. */
export async function buildStaticSite(
  ctx: TaskContext,
  command: string,
  project: string,
  output: string
): Promise<void> {
  if (inPipeline('git:update')) {
    throw new Error('static site builds upload a local artifact: remove the git recipe')
  }
  const cwd = resolve(project)
  const manager = pmCommands(ctx.config.packageManager ?? 'npm')
  await local(manager.exec(command), { cwd, env: nativeBuild().env })
  const directory = resolve(cwd, output)
  const info = await stat(directory).catch(() => null)
  if (!info?.isDirectory()) {
    throw new Error(`static build output missing at ${directory}`)
  }
  task('deploy:update_code', ({ paths }) => upload(`${directory}/.`, paths.release))
}

const warned = new Set<string>()

export function warnStaticAlias(ctx: TaskContext, recipe: string): void {
  if (warned.has(recipe)) return
  warned.add(recipe)
  ctx.logger.warning(
    `recipes/${recipe}_static is deprecated: import recipes/${recipe} and set build: { location: "local", static: true }`
  )
}
