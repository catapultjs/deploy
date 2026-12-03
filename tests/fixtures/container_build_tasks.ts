import { before, after, container, setPipeline, task } from '../../index.ts'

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
  if (process.env.FAIL_CONTAINER_TASK) await container('exit 23')
})

if (recipe.startsWith('laravel_')) {
  before('native:build', 'deploy:prepare_build')
  after('deploy:prepare_build', 'test:generate')
  after('native:build', 'test:package')
} else {
  setPipeline([
    `${recipe}:prepare`,
    'deploy:prepare_build',
    'test:generate',
    'deploy:build',
    'test:package',
    'deploy:release',
    'deploy:update_code',
  ])
}
