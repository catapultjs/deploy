import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { local, pmCommands, set, type TaskContext } from '../../index.ts'
import { nativeBuild } from '../native/config.ts'

/** Static site export is currently supported on the local build machine. */
export function staticSiteBuild(): boolean {
  const { location, static: enabled } = nativeBuild()
  if (enabled && location !== 'local') {
    throw new Error('static site builds require build.location "local"')
  }
  return enabled === true
}

/** Generate a site and point the existing transfer task at its public output. */
export async function buildStaticSite(
  ctx: TaskContext,
  command: string,
  project: string,
  output: string
): Promise<void> {
  const cwd = resolve(project)
  const manager = pmCommands(ctx.config.packageManager ?? 'npm')
  await local(manager.exec(command), { cwd, env: nativeBuild().env })
  const directory = resolve(cwd, output)
  const info = await stat(directory).catch(() => null)
  if (!info?.isDirectory()) {
    throw new Error(`static build output missing at ${directory}`)
  }
  set('source_path', `${directory}/.`)
}

const warned = new Set<string>()

export function warnStaticAlias(ctx: TaskContext, recipe: string): void {
  if (warned.has(recipe)) return
  warned.add(recipe)
  ctx.logger.warning(
    `recipes/${recipe}_static is deprecated: import recipes/${recipe} and set build: { location: "local", static: true }`
  )
}
