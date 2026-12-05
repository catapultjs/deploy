import { after, before, defineConfig, set } from '@catapultjs/deploy'
import '@catapultjs/deploy/recipes/laravel_rust'
import '@catapultjs/deploy/recipes/systemd'
import '@catapultjs/deploy/recipes/rsync'

set('build', { location: 'remote' })
set('systemd_services', ['laravel-rust-server', 'laravel-rust-worker'])
set('systemd_unit_files', [
  'deploy/laravel-rust-server.service',
  'deploy/laravel-rust-worker.service',
])
set('rsync_excludes', ['node_modules', '.catapult', 'target', 'public/build', '.env', 'storage'])

before('deploy:publish', 'systemd:install')
after('deploy:publish', 'systemd:restart')

export default defineConfig({
  keepReleases: 3,
  hosts: [
    {
      name: 'production',
      ssh: 'deploy@example.com',
      deployPath: '/home/deploy/laravel-rust',
      healthcheck: {
        url: 'http://127.0.0.1:8000/up',
        retries: 10,
      },
    },
  ],
})
