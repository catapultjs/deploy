/**
 * This oracle observes frontend builds at the end of each Catapult.deploy()
 * call using the Laravel Go or Rust recipe and local or container build mode.
 *
 * await catapult.deploy() // → one frontend build shared across selected hosts
 * await catapult.deploy() // → a new frontend build using the current inputs
 *
 * A failed build belongs to the deployment that attempted it. A later call
 * with corrected inputs can build successfully on the same Catapult instance.
 * For every deployment with laravel:assets enabled, one frontend build is
 * shared by the hosts (docs/guide/recipes/laravel_go.md, Assets). For every
 * later deployment with valid inputs, the build uses those inputs even after
 * an earlier failure (decision by Jérémy Chaufourier, GitHub batosai, 2026-12-04).
 *
 * The model predicts build invocations and the final result from the supplied
 * frontend inputs. The driver uses the real deployment and asset task with
 * local stand-ins for SSH and npm. Native compilation and upload run separately
 * in the full recipe and are outside the frontend build contract here.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { differs, oracleProperty, pass, type Observation } from '@tanstack/oracles'
import fc from 'fast-check'
import { vi } from 'vitest'

const histories = fc.record({
  recipe: fc.constantFrom('laravel_go', 'laravel_rust'),
  location: fc.constantFrom('local', 'container'),
  hosts: fc.integer({ min: 1, max: 3 }),
  firstFails: fc.boolean(),
  source: fc.nat(),
})
type History = typeof histories extends fc.Arbitrary<infer Value> ? Value : never
const authority = 'Decision by Jérémy Chaufourier (GitHub batosai), 2026-12-04.'
const limits = 'Two sequential deployments, one to three hosts, simulated SSH and npm.'
const buildLaw = 'one frontend build per deployment'
const freshLaw = 'frontend builds use current inputs after success or failure'

async function drive(history: History, observe: (checkpoint: string, value: unknown) => void) {
  const directory = await mkdtemp(join(tmpdir(), 'cata-assets-oracle-'))
  const log = join(directory, 'builds')
  try {
    await writeFile(log, '')
    await writeFile(join(directory, 'ssh'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
    await writeFile(
      join(directory, 'npm'),
      '#!/bin/sh\nif [ "$1" = run ]; then\n  printf "%s\\n" "$ORACLE_ASSET_INPUT" >> "$ORACLE_ASSET_LOG"\n  test "$ORACLE_ASSET_INPUT" != fail\nfi\n',
      { mode: 0o755 }
    )
    vi.stubEnv('PATH', directory + delimiter + process.env.PATH)
    vi.stubEnv('ORACLE_ASSET_LOG', log)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.resetModules()
    const { Catapult, set, setPipeline } = await import('../index.ts')
    if (history.recipe === 'laravel_go') await import('../recipes/laravel_go.ts')
    else await import('../recipes/laravel_rust.ts')
    const catapult = new Catapult({
      verbose: 0,
      packageManager: 'npm',
      hosts: Array.from({ length: history.hosts }, (_, index) => ({
        name: `web-${index}`,
        ssh: 'probe.invalid',
        deployPath: join(directory, `host-${index}`),
        multiplexing: false,
      })),
    })
    set('build', { location: history.location })
    setPipeline(['laravel:assets'])
    const inputs = [
      history.firstFails ? 'fail' : `before-${history.source}`,
      `after-${history.source}`,
    ]
    for (const [index, input] of inputs.entries()) {
      vi.setSystemTime(new Date(index * 1000))
      vi.stubEnv('ORACLE_ASSET_INPUT', input)
      const before = await readFile(log, 'utf8')
      let failed = false
      try {
        await catapult.deploy()
      } catch {
        failed = true
      }
      const after = await readFile(log, 'utf8')
      const builds = after.slice(before.length).trim().split('\n').filter(Boolean)
      observe(`deployment ${index + 1}`, { builds, failed })
    }
  } finally {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    await rm(directory, { recursive: true, force: true })
  }
}

function corruptSecond(trace: ReadonlyArray<Observation>, value: unknown) {
  return trace.map((item, index) => (index === 1 ? { ...item, value } : item))
}

oracleProperty({
  id: 'laravel-assets-per-deploy',
  owns: ['recipes/laravel_native/index.ts#buildLocalAssets'],
  law: {
    statement:
      'For every local or container deployment with laravel:assets enabled, one frontend build is shared across the selected hosts.',
    authority: 'docs/guide/recipes/laravel_go.md, Assets. ' + authority,
    limits,
  },
  histories: {
    arbitrary: histories,
    runs: 25,
    fixedSeeds: [20261204],
    states: ['multiple hosts'],
    constructed: [
      {
        name: 'two hosts',
        enters: ['multiple hosts'],
        build: (base) => ({ ...base, hosts: 2, firstFails: false }),
      },
    ],
  },
  reached: ({ hosts }) => (hosts > 1 ? ['multiple hosts'] : []),
  model: () => [1, 1],
  driver: drive,
  check: (_, trace, expected) => {
    for (const [index, count] of expected.entries()) {
      const result = trace[index]?.value as { builds: string[] } | undefined
      const violation = differs(`deployment ${index + 1}`, buildLaw, result?.builds.length, count)
      if (violation) return violation
    }
    return pass
  },
  calibrations: [
    {
      name: 'builds separately for two hosts',
      law: buildLaw,
      history: { constructed: 'two hosts' },
      corrupt: (trace) => corruptSecond(trace, { builds: ['a', 'a'], failed: false }),
    },
  ],
})

oracleProperty({
  id: 'laravel-assets-fresh-input',
  owns: ['recipes/laravel_native/index.ts#buildLocalAssets'],
  law: {
    statement:
      'For every subsequent deployment with valid frontend inputs, the frontend build uses the current inputs even after a prior failure.',
    authority,
    limits,
  },
  histories: {
    arbitrary: histories,
    runs: 25,
    fixedSeeds: [20261204],
    states: ['after success', 'after failure'],
    constructed: [
      {
        name: 'after success',
        enters: ['after success'],
        build: (base) => ({ ...base, firstFails: false }),
      },
      {
        name: 'after failure',
        enters: ['after failure'],
        build: (base) => ({ ...base, firstFails: true }),
      },
    ],
  },
  reached: ({ firstFails }) => [firstFails ? 'after failure' : 'after success'],
  model: ({ firstFails, source }) => ({ firstFailed: firstFails, current: `after-${source}` }),
  driver: drive,
  check: (_, trace, expected) => {
    const first = trace[0]?.value as { failed: boolean } | undefined
    const next = trace[1]?.value as { builds: string[]; failed: boolean } | undefined
    return (
      differs('first build result', freshLaw, first?.failed, expected.firstFailed) ??
      differs(
        'second build result',
        freshLaw,
        { input: next?.builds.at(-1), failed: next?.failed },
        { input: expected.current, failed: false }
      ) ??
      pass
    )
  },
  calibrations: [
    {
      name: 'reuses stale output',
      law: freshLaw,
      history: { constructed: 'after success' },
      corrupt: (trace) => corruptSecond(trace, { builds: [], failed: false }),
    },
    {
      name: 'reuses cached failure',
      law: freshLaw,
      history: { constructed: 'after failure' },
      corrupt: (trace) => corruptSecond(trace, { builds: [], failed: true }),
    },
  ],
})
