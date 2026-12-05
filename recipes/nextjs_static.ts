/**
 * TYPE: local-build
 * DESCRIPTION:
 * Deprecated: use recipes/nextjs with build.location "local" and build.static true.
 */
import { task, desc, set, before, local, type TaskContext } from '../index.ts'
import { warnStaticAlias } from './node/static.ts'

set('source_path', './out/.')

desc('Builds the Next.js application locally')
task('deploy:build', async (ctx: TaskContext) => {
  warnStaticAlias(ctx, 'nextjs')
  await local('next build')
})

before('deploy:lock', 'deploy:build')
