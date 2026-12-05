import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { loadJsonConfig } from '../../src/config/json/loader.ts'
import { before, after, container, getPipeline, remove, task } from '../../index.ts'

const recipe = process.env.CONTAINER_BUILD_RECIPE ?? 'nextjs'
await import(`../../recipes/${recipe}.ts`)

task('test:generate', async () => {
  await container('echo prepared > generated.txt')
})

task('test:package', async () => {
  const output = {
    nextjs: '.next/standalone',
    adonisjs: 'build',
    laravel_go: 'public',
    laravel_rust: 'resources/views',
  }[recipe]
  if (!output) throw new Error(`Unexpected recipe: ${recipe}`)
  if (recipe === 'nextjs') await container('test -d .next/standalone/.next/static')
  await container(`cp generated.txt ${output}/generated.txt`)
  if (recipe.startsWith('laravel_'))
    await container('mkdir -p bootstrap/ssr && cp generated.txt bootstrap/ssr/generated.txt')
  if (process.env.FAIL_CONTAINER_TASK) await container('exit 23')
})

const build = recipe.startsWith('laravel_') ? 'native:build' : 'deploy:build'
if (recipe === 'adonisjs') {
  await writeFile(
    'container-task-config.json',
    JSON.stringify({
      version: 1,
      recipes: ['adonisjs'],
      config: { hosts: [{ name: 'web', ssh: 'deploy@web', deployPath: '/srv/app' }] },
      store: { build: { location: 'container' } },
      tasks: {
        'test:check-ssr': [
          {
            container: {
              command: 'test -f build/package.json && echo prepared > build/generated.txt',
            },
          },
        ],
      },
      after: { 'deploy:build': 'test:check-ssr' },
    })
  )
  await loadJsonConfig('container-task-config.json')
  assert.ok(!getPipeline().includes('deploy:install'))
  remove('ace:migration:run')
} else {
  before(build, 'test:generate')
  after(build, 'test:package')
}
