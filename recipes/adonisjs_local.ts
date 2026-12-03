/**
 * TYPE: local-build
 * DESCRIPTION:
 * Deprecated: use recipes/adonisjs with build.location "local". Builds an AdonisJS
 * application locally, uploads the build output, then installs production dependencies
 * on the server.
 */
import { resolve } from 'node:path'
import { checkNodeRequirements } from './node/engines.ts'
import { type TaskContext, task, desc, get, set, before, after, remove } from '../index.ts'
import { artifact, usePreparedTasks } from './adonisjs.ts'

set('build_default_location', 'local')

usePreparedTasks({ serverInstall: true })

let warned = false
desc('Builds the AdonisJS application locally')
task('deploy:build', async (ctx: TaskContext) => {
  if (!warned) {
    warned = true
    ctx.logger.warning(
      'recipes/adonisjs_local is deprecated: import recipes/adonisjs and set build: { location: "local" } (or "container")'
    )
  }
  await checkNodeRequirements(ctx.host, ctx.logger, resolve(get<string>('adonisjs_path', '')), [
    '@adonisjs/core',
  ])
  await artifact(ctx)
})

// The pipeline of this recipe before the merge: build before the lock, production
// dependencies installed after the shared paths are linked.
remove('adonisjs:prepare')
remove('deploy:build')
remove('deploy:install')
before('deploy:lock', 'deploy:build')
after('deploy:shared', 'deploy:install')
