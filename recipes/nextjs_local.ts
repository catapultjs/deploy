/**
 * TYPE: local-build
 * DESCRIPTION:
 * Deprecated: use recipes/nextjs with build.location "local". Builds Next.js locally and
 * uploads a self-contained standalone server.
 */
import { resolve } from 'node:path'
import { checkNodeRequirements } from './node/engines.ts'
import { type TaskContext, task, desc, get, set, before, remove } from '../index.ts'
import { artifact, useStandaloneTasks } from './nextjs.ts'

set('shared_files', get('shared_files', ['.env']))
set('nextjs_out_path', '.next/standalone')
set('build_default_location', 'local')

useStandaloneTasks()

let warned = false
desc('Builds the Next.js standalone server locally')
task('deploy:build', async (ctx: TaskContext) => {
  if (!warned) {
    warned = true
    ctx.logger.warning(
      'recipes/nextjs_local is deprecated: import recipes/nextjs and set build: { location: "local" } (or "container")'
    )
  }
  await checkNodeRequirements(ctx.host, ctx.logger, resolve(get<string>('nextjs_path', '')), [
    'next',
  ])
  await artifact(ctx)
})

// The pipeline of this recipe before the merge: build before the lock, nothing to
// install on the server.
remove('nextjs:prepare')
remove('deploy:install')
remove('deploy:build')
before('deploy:lock', 'deploy:build')
