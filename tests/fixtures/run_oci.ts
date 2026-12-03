import { writeSync } from 'node:fs'
import { MemoryRenderer } from '@poppinss/cliui'
import { CatapultLogger } from '../../src/logger.ts'
import { set } from '../../index.ts'
import '../../recipes/deploy/release.ts'
import '../../recipes/deploy/publish.ts'
import '../../recipes/oci/index.ts'
import { deployHost, rollbackHost } from '../../src/deployer.ts'
import { inPipeline, remove, setPipeline } from '../../src/pipeline.ts'
import { runTask } from '../../src/task.ts'
import { Context } from '../../src/context.ts'
import type { Host } from '../../src/types.ts'

interface Input {
  recipe?: string
  deploy?: boolean
  store?: Record<string, unknown>
  release: string
  nextRelease?: string
  hosts: { name: string; ssh: string; deployPath: string }[]
  tasks?: string[]
  remove?: string[]
  rollback?: { host: string; target: string }
  verbose?: 0 | 1 | 2 | 3
}

const input: Input = JSON.parse(process.argv[2])
// "./name" imports a test recipe from this directory.
if (input.recipe) {
  await import(
    input.recipe.startsWith('./') ? `${input.recipe}.ts` : `../../recipes/${input.recipe}.ts`
  )
}
for (const [key, value] of Object.entries(input.store ?? {})) set(key, value)

const hosts: Host[] = input.hosts.map((host) => ({ ...host, multiplexing: false }))
const ctx = {
  release: input.release,
  hooks: {},
  config: { hosts, keepReleases: 5, verbose: input.verbose ?? 1 },
}

// As the CLI does: package manager helpers read the deploy context.
Context.set(ctx as never)

for (const release of [input.release, input.nextRelease]) {
  if (!release) continue
  const taskContext = { ...ctx, release }
  Context.set(taskContext as never)
  for (const host of hosts) {
    for (const name of input.tasks ?? []) {
      const renderer = new MemoryRenderer()
      const logger = new CatapultLogger()
      logger.useRenderer(renderer)
      try {
        await runTask(name, taskContext, host, { logger })
      } finally {
        for (const { message, stream } of renderer.getLogs()) {
          writeSync(stream === 'stderr' ? 2 : 1, message + '\n')
        }
      }
    }
  }
}
Context.set(ctx as never)

if (input.deploy) {
  for (const name of input.remove ?? []) remove(name)
  // As defineConfig does without healthcheck URL. deploy:cleanup relies on GNU find
  // and is covered by the rollback tests.
  for (const name of ['deploy:healthcheck', 'deploy:cleanup']) {
    if (inPipeline(name)) remove(name)
  }
  for (const host of hosts) await deployHost(ctx, host)
}

if (input.rollback) {
  setPipeline([])
  const host = hosts.find((candidate) => candidate.name === input.rollback!.host)!
  await rollbackHost(ctx, host, input.rollback.target)
}
