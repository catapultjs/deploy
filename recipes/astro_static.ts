/**
 * TYPE: local-build
 * DESCRIPTION:
 * Deprecated: use recipes/astro with build.location "local" and build.static true.
 */
import { type TaskContext, task, desc, local, get, set, before } from '../index.ts'
import { resolveHostStringValue } from '../src/utils.ts'
import { warnStaticAlias } from './node/static.ts'

set('astro_mode', 'production')
set('source_path', './dist/.')

desc('Builds the Astro application locally')
task('deploy:build', async (ctx: TaskContext) => {
  warnStaticAlias(ctx, 'astro')
  const mode = resolveHostStringValue(get('astro_mode'), ctx.host, 'astro_mode')
  await local(`astro build --mode ${mode}`)
})

before('deploy:lock', 'deploy:build')
