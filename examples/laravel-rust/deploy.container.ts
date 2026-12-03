import { defineConfig, set } from '@catapultjs/deploy'
import '@catapultjs/deploy/recipes/container'

// The application as a container image (see Containerfile), deployed with
// recipes/container: npx cata deploy --config deploy.container.ts
set('container_project', 'laravel-rust')
set('shared_files', ['.env'])
set('container_services', {
  web: {
    command: ['./server'],
    init: true,
    env_file: ['.env'],
    ports: ['127.0.0.1:8000:8000'],
    // A database on the host is reached as host.docker.internal.
    options: ['--add-host=host.docker.internal:host-gateway'],
  },
  worker: {
    command: ['./server', 'queue:work'],
    init: true,
    env_file: ['.env'],
    options: ['--add-host=host.docker.internal:host-gateway'],
  },
})
set('container_migrate', { service: 'web', command: ['./server', 'migrate', '--force'] })

export default defineConfig({
  keepReleases: 3,
  hosts: [
    {
      name: 'production',
      ssh: 'deploy@example.com',
      deployPath: '/home/deploy/laravel-rust-container',
      healthcheck: { url: 'http://127.0.0.1:8000/up', retries: 10 },
    },
  ],
})
