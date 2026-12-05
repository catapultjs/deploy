import { after, before, defineConfig, set, remove } from '@catapultjs/deploy'
import '@catapultjs/deploy/recipes/laravel_go'
import '@catapultjs/deploy/recipes/systemd'

// Build locally for the server with Go cross-compilation.
// Example: BUILD=remote npx cata deploy
const location = process.env.BUILD ?? 'local'

set('build', {
  location,
  ...(location === 'local' ? { static: true } : {}),
  // On a small server, build with less parallelism to save memory.
  env: location === 'remote' ? { GOFLAGS: '-p=1' } : {},
})

// With 'remote', the source code is sent with rsync, without what the server rebuilds.
if (location === 'remote') {
  await import('@catapultjs/deploy/recipes/rsync')
  set('rsync_excludes', ['node_modules', '.catapult', 'app', 'public/build', '.env', 'storage'])
}

// The recipe chooses no process manager: install the systemd units from deploy/ before
// publication, and restart them after it (rollbacks restart them too).
set('systemd_services', ['laravel-go-server', 'laravel-go-worker'])
set('systemd_unit_files', ['deploy/laravel-go-server.service', 'deploy/laravel-go-worker.service'])
before('deploy:publish', 'systemd:install')
after('deploy:publish', 'systemd:restart')

// remove('laravel:check')
// remove('laravel:assets')
// remove('laravel:migrate')

export default defineConfig({
  keepReleases: 3,
  hosts: [
    {
      name: 'production',
      ssh: 'deploy@example.com',
      deployPath: '/home/deploy/laravel-go',
      // SERVER_PORT=8000 in shared/.env
      healthcheck: { url: 'http://127.0.0.1:8000/up', retries: 10 },
    },
  ],
})
