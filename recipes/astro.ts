/**
 * TYPE: remote-build
 * DESCRIPTION:
 * This recipe builds and deploys a standalone Astro server app on the remote server.
 */
import {
  task,
  desc,
  cd,
  run,
  get,
  set,
  after,
  pmExec,
  alternateBefore,
  omitByDefault,
  type TaskContext,
} from '../index.ts'
import { q, resolveHostStringValue } from '../src/utils.ts'
import { buildStaticSite, staticSiteBuild } from './node/static.ts'

const staticBuild = () => staticSiteBuild(true)

set('astro_path', get('source_path', ''))

desc('Builds Astro on the server or exports a static site locally')
task('deploy:build', async (ctx: TaskContext) => {
  const astroPath = get<string>('astro_path')
  if (staticBuild()) {
    const mode = resolveHostStringValue(get('astro_mode', 'production'), ctx.host, 'astro_mode')
    return buildStaticSite(ctx, `astro build --mode ${q(mode)}`, astroPath, 'dist')
  }
  cd(`{{release_path}}/${astroPath}`)
  run(`${pmExec('astro')} build`)
})

after('deploy:update_code', 'deploy:install')
after('deploy:shared', 'deploy:build')
alternateBefore('deploy:lock', 'deploy:build', staticBuild)
omitByDefault('deploy:install', staticBuild)
omitByDefault('deploy:shared', staticBuild)
