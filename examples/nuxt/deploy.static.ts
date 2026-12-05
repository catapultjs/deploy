import { defineConfig, set } from '@catapultjs/deploy'
import '@catapultjs/deploy/recipes/nuxt'

set('build', { location: 'local', static: true })

export default defineConfig({
  keepReleases: 2,
  hosts: [
    {
      name: 'production',
      ssh: 'deploy@192.168.122.148',
      deployPath: '/home/deploy/deploy-nuxt-static',
    },
  ],
})
