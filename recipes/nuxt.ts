/**
 * TYPE: remote-build
 * DESCRIPTION:
 * This recipe builds and deploys a Nuxt app directly on the remote server.
 */
import type {} from '../src/types.ts'
import {
  task,
  desc,
  run,
  get,
  set,
  cd,
  after,
  pmExec,
  alternateBefore,
  omitByDefault,
  type TaskContext,
} from '../index.ts'
import { buildStaticSite, staticSiteBuild } from './node/static.ts'

declare module '../src/types.ts' {
  interface TaskRegistry {
    'nuxt:generate': true
  }
}

set('shared_files', ['.env'])
const staticBuild = () => staticSiteBuild(true)

set('nuxt_path', get('source_path', ''))

desc('Builds Nuxt on the server or generates a static site locally')
task('deploy:build', async (ctx: TaskContext) => {
  const nuxtPath = get<string>('nuxt_path')
  if (staticBuild()) {
    return buildStaticSite(ctx, 'nuxt generate', nuxtPath, '.output/public')
  }
  cd(`{{release_path}}/${nuxtPath}`)
  run(`${pmExec('nuxt')} build`)
})

desc('Generates the Nuxt static files')
task('nuxt:generate', () => {
  const nuxtPath = get<string>('nuxt_path')
  cd(`{{release_path}}/${nuxtPath}`)
  run(`${pmExec('nuxt')} generate`)
})

after('deploy:update_code', 'deploy:install')
after('deploy:shared', 'deploy:build')
alternateBefore('deploy:lock', 'deploy:build', staticBuild)
omitByDefault('deploy:install', staticBuild)
omitByDefault('deploy:shared', staticBuild)
