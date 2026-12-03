import { writeSync } from 'node:fs'
import { MemoryRenderer } from '@poppinss/cliui'
import { set, runTask } from '../../index.ts'
import { Context } from '../../src/context.ts'
import { getPipeline } from '../../src/pipeline.ts'
import { CatapultLogger } from '../../src/logger.ts'
import '../../recipes/nextjs_local.ts'

const { store, uploadOnly } = JSON.parse(process.argv[2])
for (const [key, value] of Object.entries(store)) set(key, value)
const host = {
  name: 'test',
  ssh: 'deploy@example.test',
  deployPath: '/srv/app',
  multiplexing: false,
}
const context = { release: 'test', hooks: {}, config: { hosts: [host], keepReleases: 5 } }
Context.set(context)
if (!uploadOnly) await runTask('deploy:build', context, host)
const renderer = new MemoryRenderer()
const logger = new CatapultLogger()
logger.useRenderer(renderer)
await runTask('deploy:update_code', context, host, { logger })
for (const { message } of renderer.getLogs()) writeSync(2, message + '\n')
writeSync(1, JSON.stringify(getPipeline()) + '\n')
