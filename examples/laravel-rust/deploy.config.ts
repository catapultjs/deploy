import { after, before, defineConfig, set, remove } from '@catapultjs/deploy'
import '@catapultjs/deploy/recipes/laravel_rust'
import '@catapultjs/deploy/recipes/systemd'

// Build locally with Cargo. Set up a target toolchain when cross-compiling.
// Example: BUILD=remote npx cata deploy
const location = process.env.BUILD ?? 'local'

set('build', {
  location,
  ...(location === 'local' ? { static: true } : {}),
  env: {
    ...(location === 'local' ? { CC_x86_64_unknown_linux_musl: 'musl-gcc' } : {}),
    // On a small server, build with less parallelism to save memory.
    ...(location === 'remote' ? { CARGO_BUILD_JOBS: '1' } : {}),
  },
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

// remove('laravel:check')
// remove('laravel:assets')
// remove('laravel:migrate')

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
