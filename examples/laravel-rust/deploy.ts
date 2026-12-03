import { after, before, defineConfig, set } from '@catapultjs/deploy'
import '@catapultjs/deploy/recipes/laravel_rust'
import '@catapultjs/deploy/recipes/systemd'

// Where the binary is built: 'container' (Docker or Podman on this machine, for the
// server platform), 'local' (only on a Linux machine of the server architecture) or 'remote' (on the server).
// Example: BUILD=remote npx cata deploy
const location = process.env.BUILD ?? 'container'

set('native_build', {
  location,
  // On a small server, build with less parallelism to save memory.
  env: location === 'remote' ? { CARGO_BUILD_JOBS: '1' } : {},
})

// With 'remote', the source code is sent with rsync, without what the server rebuilds.
if (location === 'remote') {
  await import('@catapultjs/deploy/recipes/rsync')
  set('rsync_excludes', ['node_modules', 'target', '.catapult', 'public/build', '.env', 'storage'])
}

// The recipe chooses no process manager: install the systemd units from deploy/ before
// publication, and restart them after it (rollbacks restart them too).
set('systemd_services', ['laravel-rust-server', 'laravel-rust-worker'])
set('systemd_unit_files', [
  'deploy/laravel-rust-server.service',
  'deploy/laravel-rust-worker.service',
])
before('deploy:publish', 'systemd:install')
after('deploy:publish', 'systemd:restart')

export default defineConfig({
  keepReleases: 3,
  hosts: [
    {
      name: 'production',
      ssh: 'deploy@example.com',
      deployPath: '/home/deploy/laravel-rust',
      // SERVER_PORT=8000 in shared/.env
      healthcheck: { url: 'http://127.0.0.1:8000/up', retries: 10 },
    },
  ],
})
