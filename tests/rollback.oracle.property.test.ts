/**
 * This oracle observes Catapult.rollback through the release links, hook order
 * and error reported to the caller. It covers rollbackHost and its link switch.
 *
 * rollback() // → current A, previous consumed, when previous was A
 * rollback({ release: 'C' }) // → current C even if the healthcheck fails
 *
 * For every attempt that fails before switching releases, both links retain
 * their values. A successful switch consumes previous. If a later step fails,
 * the target remains active and the error identifies the active release and
 * the failed step. Decision by Jérémy Chaufourier (GitHub batosai), 2026-12-04.
 * The hook order follows docs/guide/pipeline.md, Rollback.
 * Configured PM2 and systemd tasks run before onRollback and healthcheck.
 * For every restart failure, the target remains active and subsequent steps
 * do not run. Decision by Jérémy Chaufourier (GitHub batosai), 2026-12-04.
 * A missing implicit target or an invalid name is rejected before the hooks.
 * The target announcement appears at normal verbosity and above when a target
 * is selected. A failure after switching preserves the original message and
 * cause. Decision by Jérémy Chaufourier (GitHub batosai), 2026-12-04.
 *
 * The model predicts link state from the selected target and failure phase.
 * The driver runs Catapult against temporary release directories with a local
 * SSH stand-in. The histories cover manual rollback with a previous release
 * with optional local substitutes for PM2 and systemd tasks. Transport
 * failures and the behavior of the service managers themselves are excluded.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { differs, oracleProperty, pass } from '@tanstack/oracles'
import { vi } from 'vitest'
import { Verbose } from '../src/enums.ts'

const fakeSsh = `#!${process.execPath}
const { spawnSync } = require('node:child_process')
const match = process.argv.at(-1).match(/echo ([A-Za-z0-9+/=]+)\\|/)
if (!match) process.exit(2)
const command = Buffer.from(match[1], 'base64').toString()
process.exit(spawnSync('bash', ['-c', command], { stdio: 'inherit' }).status ?? 1)
`
const phases = ['before', 'after', 'healthcheck'] as const
const pm2AndSystemd = ['pm2:startOrReload', 'pm2:save', 'systemd:restart']
const law = 'rollback reports the outcome of the release switch'

oracleProperty({
  id: 'rollback-release-switch',
  owns: ['src/deployer.ts#rollbackHost'],
  law: {
    statement:
      'For every rollback, a failure before switching preserves both links, a successful switch consumes previous, and a later failure stops subsequent steps and identifies the active release and failed step while preserving the original error. A selected target is announced at normal verbosity and above.',
    authority:
      'docs/guide/pipeline.md, Rollback. Decision by Jérémy Chaufourier (GitHub batosai), 2026-12-04.',
    limits: 'Manual rollback with simulated service manager tasks and no transport failures.',
  },
  histories: [
    ...(['implicit', 'C'] as const).flatMap((target) =>
      (['none', ...phases] as const).map((failure) => ({
        target,
        failure,
        services: [],
        restarts: [],
        healthcheck: true,
      }))
    ),
    { target: 'B', failure: 'none', services: [], restarts: [], healthcheck: true },
    { target: 'missing', failure: 'none', services: [], restarts: [], healthcheck: true },
    ...['none', ...pm2AndSystemd].map((failure) => ({
      target: 'implicit',
      failure,
      services: ['systemd:restart', 'pm2:start', 'pm2:save', 'pm2:startOrReload'],
      restarts: pm2AndSystemd,
      healthcheck: true,
    })),
    ...['none', 'pm2:start'].map((failure) => ({
      target: 'C',
      failure,
      services: ['pm2:start'],
      restarts: ['pm2:start'],
      healthcheck: false,
    })),
  ]
    .map((history) => ({ ...history, hasPrevious: true, verbose: Verbose.SILENT as Verbose }))
    .concat([
      {
        target: 'implicit',
        failure: 'none',
        services: [],
        restarts: [],
        healthcheck: true,
        hasPrevious: false,
        verbose: Verbose.NORMAL,
      },
      {
        target: 'invalid.name',
        failure: 'none',
        services: [],
        restarts: [],
        healthcheck: true,
        hasPrevious: true,
        verbose: Verbose.SILENT,
      },
      ...[Verbose.NORMAL, Verbose.TRACE].map((verbose) => ({
        target: 'implicit',
        failure: 'none',
        services: [],
        restarts: [],
        healthcheck: true,
        hasPrevious: true,
        verbose,
      })),
    ]),
  label: ({ target, failure, services, hasPrevious, verbose }) =>
    `${target} / ${failure}${services.length ? ` / ${services.join(', ')}` : ''}${hasPrevious ? '' : ' / no previous'}${verbose ? ` / verbosity ${verbose}` : ''}`,
  model({ target, failure, restarts, healthcheck, hasPrevious, verbose }) {
    const targetRelease = target === 'implicit' ? (hasPrevious ? 'A' : null) : target
    const reachesHooks = targetRelease !== null && targetRelease !== 'invalid.name'
    const switched = failure !== 'before' && (targetRelease === 'A' || targetRelease === 'C')
    const current = switched ? (target === 'implicit' ? 'A' : 'C') : 'B'
    const order = ['before', ...restarts, 'after', ...(healthcheck ? ['healthcheck'] : [])]
    const events = switched
      ? failure === 'none'
        ? order
        : order.slice(0, order.indexOf(failure) + 1)
      : reachesHooks
        ? ['before']
        : []
    return {
      state: {
        current,
        previous: switched || !hasPrevious ? null : 'A',
        events,
        announcements:
          targetRelease && verbose >= Verbose.NORMAL ? [`rollback to ${targetRelease}`] : [],
        hookReleases: events
          .filter((event) => event === 'before' || event === 'after')
          .map(() => targetRelease),
      },
      failed: !switched || failure !== 'none',
      diagnostic:
        switched && failure !== 'none'
          ? {
              release: `release ${current} is active`,
              originalError: `fixture failure at ${failure}`,
              step:
                failure === 'after'
                  ? 'onRollback'
                  : failure === 'healthcheck'
                    ? 'deploy:healthcheck'
                    : failure,
            }
          : null,
    }
  },
  async driver({ target, failure, services, healthcheck, hasPrevious, verbose }, observe) {
    const directory = await mkdtemp(join(tmpdir(), 'cata-rollback-oracle-'))
    const path = process.env.PATH
    try {
      await writeFile(join(directory, 'ssh'), fakeSsh, { mode: 0o755 })
      process.env.PATH = `${directory}${delimiter}${path ?? ''}`
      vi.resetModules()
      const { observeRollback } = await import('./fixtures/observe_rollback.ts')
      observe(
        'rollback result',
        await observeRollback(
          directory,
          target,
          failure,
          services,
          healthcheck,
          hasPrevious,
          verbose
        )
      )
    } finally {
      if (path === undefined) delete process.env.PATH
      else process.env.PATH = path
      await rm(directory, { recursive: true, force: true })
    }
  },
  check(_, trace, expected) {
    const result = trace[0]?.value as
      | (typeof expected.state & {
          failed: boolean
          diagnostic: string | null
          originalError: string | null
        })
      | undefined
    const state = result && {
      current: result.current,
      previous: result.previous,
      events: result.events,
      hookReleases: result.hookReleases,
      announcements: result.announcements,
    }
    return (
      differs('release links and hooks', law, state, expected.state) ??
      differs('rollback rejection', law, result?.failed, expected.failed) ??
      differs(
        'original cause',
        law,
        result?.originalError,
        expected.diagnostic?.originalError ?? null
      ) ??
      differs(
        'failure after switching',
        law,
        !expected.diagnostic ||
          Boolean(
            result?.diagnostic?.includes(expected.diagnostic.release) &&
            result.diagnostic.includes(expected.diagnostic.step) &&
            result.diagnostic.includes(expected.diagnostic.originalError)
          ),
        true,
        expected.diagnostic
          ? `expected ${expected.diagnostic.release} and ${expected.diagnostic.step} in ${result?.diagnostic}`
          : undefined
      ) ??
      pass
    )
  },
  calibrations: [
    {
      name: 'loses the rollback observation',
      law,
      history: { enumerated: 'implicit / none' },
      corrupt: () => [],
    },
  ],
})
