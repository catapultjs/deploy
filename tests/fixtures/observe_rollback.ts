import { mkdir, readlink, symlink } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { MemoryRenderer } from '@poppinss/cliui'
import { Catapult } from '../../src/api.ts'
import { type Verbose } from '../../src/enums.ts'
import { logger } from '../../src/logger.ts'
import { onBeforeRollback, onRollback, setPipeline } from '../../src/pipeline.ts'
import { task } from '../../src/task.ts'

export async function observeRollback(
  base: string,
  target: string,
  failure: string,
  services: readonly string[],
  healthcheck: boolean,
  hasPrevious: boolean,
  verbose: Verbose
) {
  for (const name of ['A', 'B', 'C']) {
    await mkdir(join(base, 'releases', name), { recursive: true })
  }
  await mkdir(join(base, '.catapult'))
  await symlink(join(base, 'releases/B'), join(base, 'current'))
  if (hasPrevious) await symlink(join(base, 'releases/A'), join(base, 'previous'))

  const app = new Catapult({
    verbose,
    hosts: [
      {
        name: 'test',
        ssh: 'local',
        deployPath: base,
        multiplexing: false,
        healthcheck: healthcheck ? { url: 'http://localhost' } : undefined,
      },
    ],
  })
  const events: string[] = []
  const hookReleases: string[] = []
  function record(step: string) {
    events.push(step)
    if (step === failure) throw new Error(`fixture failure at ${step}`)
  }
  onBeforeRollback((ctx) => {
    hookReleases.push(ctx.release)
    record('before')
  })
  onRollback((ctx) => {
    hookReleases.push(ctx.release)
    record('after')
  })
  for (const service of services) task(service, () => record(service))
  task('deploy:healthcheck', () => record('healthcheck'))
  setPipeline([...services, ...(healthcheck ? ['deploy:healthcheck'] : [])])

  let failed = false
  let diagnostic: string | null = null
  let originalError: string | null = null
  const renderer = new MemoryRenderer()
  logger.useRenderer(renderer)
  try {
    await app.rollback({ release: target === 'implicit' ? undefined : target })
  } catch (cause) {
    failed = true
    if (failure !== 'none' && failure !== 'before') {
      const error = cause as Error
      diagnostic = error.message
      originalError = error.cause instanceof Error ? error.cause.message : null
    }
  }

  async function releaseAt(name: string) {
    try {
      return basename(await readlink(join(base, name)))
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw cause
    }
  }

  return {
    current: await releaseAt('current'),
    previous: await releaseAt('previous'),
    failed,
    diagnostic,
    originalError,
    announcements: renderer.getLogs().flatMap(({ message }) => {
      const index = message.indexOf('rollback to ')
      return index === -1 ? [] : [message.slice(index)]
    }),
    events,
    hookReleases,
  }
}
