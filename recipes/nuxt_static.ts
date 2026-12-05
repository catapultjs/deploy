/**
 * TYPE: local-build
 * DESCRIPTION:
 * Deprecated: use recipes/nuxt with build.location "local" and build.static true.
 */
import { task, desc, set, before, local, type TaskContext } from '../index.ts'
import { warnStaticAlias } from './node/static.ts'

set('source_path', './.output/public/.')

desc('Builds the Nuxt application locally')
task('deploy:build', async (ctx: TaskContext) => {
  warnStaticAlias(ctx, 'nuxt')
  await local(`nuxt generate`)
})

before('deploy:lock', 'deploy:build')
