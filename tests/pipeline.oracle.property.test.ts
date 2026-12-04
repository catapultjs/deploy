/**
 * This oracle owns the order returned by getPipeline after setPipeline,
 * before, after and remove, including the state left behind when a call throws.
 * It covers those entry points and their PipelineStore implementations.
 *
 * setPipeline(['a', 'b', 'a']) // → ['b', 'a']
 * before('b', 'a')             // → ['a', 'b']
 * before('b', 'a')             // → ['a', 'b']
 * after('missing', 'a')        // → throws, leaving ['a', 'b']
 * after('missing', 'missing')  // → throws, leaving ['a', 'b']
 * before('a', 'a')             // → succeeds, leaving ['a', 'b']
 * remove('missing')            // → throws, leaving ['a', 'b']
 *
 * For every replacement, the last occurrence of each task determines its
 * position (tests/pipeline.spec.ts, “setPipeline deduplicates tasks while
 * preserving last occurrence order”).
 * For every placement with distinct names and a present target, the moved task
 * occupies the adjacent position, the other tasks keep their order and
 * repeating the placement preserves that result (docs/guide/api.md, before
 * and after).
 * For every placement with an absent target, the call throws and preserves the
 * pipeline. Decision by Jérémy Chaufourier (GitHub batosai), 2026-12-04.
 * For every placement of a present task relative to itself, the call succeeds
 * and preserves the pipeline. For every removal of an absent task, the call
 * throws and preserves the pipeline. Decision by Jérémy Chaufourier
 * (GitHub batosai), 2026-12-04.
 *
 * For every task visible in both build modes, placements and removals affect
 * both orders, even when the build mode changes afterward. An omitted task
 * remains available as a placement anchor and for removal. A distinct-task
 * placement restores an omitted task, self-placement preserves its omission,
 * and pipeline replacement discards inherited omissions. Decision by Jérémy
 * Chaufourier (GitHub batosai), 2026-12-04. For every removal of an omitted
 * task, the old omission is discarded, so a recipe that registers the task
 * again makes it visible. Decision by Jérémy Chaufourier (GitHub batosai),
 * 2026-12-05.
 *
 * The model derives order from last occurrences and the desired neighbors.
 * The driver reads the whole list after each call, so losing a task during a
 * rejected placement is observable even when the expected exception occurs.
 * Histories vary the starting order, task names and placement direction.
 * These tests observe pipeline state and leave task execution to other tests.
 */
import { differs, oracleProperty, pass, type Observation } from '@tanstack/oracles'
import fc from 'fast-check'
import {
  after,
  alternateBefore,
  before,
  getPipeline,
  omitByDefault,
  remove,
  setPipeline,
} from '../src/pipeline.ts'

const taskName = fc.oneof(fc.constantFrom('a', 'b', 'c'), fc.string({ maxLength: 20 }))
const tasks = fc.array(taskName, { maxLength: 12 })
const placementDirection = fc.constantFrom('before', 'after')
const placements = { before, after }

function lastOccurrences(input: string[]): string[] {
  return input.filter((task, index) => input.lastIndexOf(task) === index)
}

function compare(law: string, trace: ReadonlyArray<Observation>, expected: unknown[]) {
  for (const [index, value] of expected.entries()) {
    const checkpoint = trace[index]?.checkpoint ?? `operation ${index + 1}`
    const difference = differs(checkpoint, law, trace[index]?.value, value)
    if (difference) return difference
  }
  return pass
}

function corruptOrder(trace: ReadonlyArray<Observation>) {
  return trace.map((item, index) => (index === 0 ? { ...item, value: [] } : item))
}

const replacementLaw = 'pipeline replacement order'
oracleProperty({
  id: 'pipeline-replacement',
  owns: ['src/pipeline.ts#setPipeline', 'src/pipeline.ts#getPipeline'],
  law: {
    statement: 'For every replacement, the last occurrence of each task determines its position.',
    authority:
      'tests/pipeline.spec.ts, setPipeline deduplicates tasks while preserving last occurrence order',
    limits: 'Lists of up to twelve task names, each up to twenty characters.',
  },
  histories: {
    arbitrary: tasks,
    runs: 100,
    fixedSeeds: [20261204],
    states: ['empty', 'duplicates'],
    constructed: [
      { name: 'empty replacement', enters: ['empty'], build: () => [] },
      { name: 'duplicate tasks', enters: ['duplicates'], build: () => ['a', 'b', 'a'] },
    ],
  },
  reached(input) {
    if (input.length === 0) return ['empty']
    return new Set(input).size < input.length ? ['duplicates'] : []
  },
  model: (input) => [lastOccurrences(input)],
  driver(input, observe) {
    try {
      setPipeline(input)
    } catch (error) {
      observe('replacement', error)
      return
    }
    observe('replacement', getPipeline())
  },
  check: (_, trace, expected) => compare(replacementLaw, trace, expected),
  calibrations: [
    {
      name: 'drops tasks during replacement',
      law: replacementLaw,
      history: { constructed: 'duplicate tasks' },
      corrupt: corruptOrder,
    },
  ],
})

const placementInputs = fc.record({
  initial: tasks,
  anchor: taskName,
  task: taskName,
  direction: placementDirection,
  position: fc.nat(12),
})

type PlacementInput = typeof placementInputs extends fc.Arbitrary<infer Input> ? Input : never

// Put the target at a generated position and derive a distinct spelling if needed.
function resolvePlacement(input: PlacementInput) {
  const { initial, anchor, direction, position } = input
  const remaining = initial.filter((task) => task !== anchor)
  return {
    initial: [...remaining.slice(0, position), anchor, ...remaining.slice(position)],
    anchor,
    task: input.task === anchor ? `${input.task}:` : input.task,
    direction,
  }
}

function observePlacement(
  input: ReturnType<typeof resolvePlacement>,
  checkpoint: string,
  observe: (checkpoint: string, value: unknown) => void
) {
  observe(
    checkpoint,
    observeMutation(() => placements[input.direction](input.anchor, input.task))
  )
}

function observeMutation(mutate: () => void) {
  let threw = false
  try {
    mutate()
  } catch {
    threw = true
  }
  return { threw, pipeline: getPipeline() }
}

const placementLaw = 'adjacent placement order'
oracleProperty({
  id: 'pipeline-placement',
  owns: ['src/pipeline.ts#before', 'src/pipeline.ts#after'],
  law: {
    statement:
      'For every placement with distinct names and a present target, the call succeeds, only the moved task changes position, and repeating the call preserves the result.',
    authority: 'docs/guide/api.md, before and after',
    limits: 'One placement and its repetition per history, with bounded starting lists.',
  },
  histories: {
    arbitrary: placementInputs,
    runs: 100,
    fixedSeeds: [20261204],
    states: ['move existing before', 'insert new after'],
    constructed: [
      {
        name: 'move existing before',
        enters: ['move existing before'],
        build: () => ({
          initial: ['b', 'c'],
          anchor: 'a',
          task: 'c',
          direction: 'before',
          position: 0,
        }),
      },
      {
        name: 'insert new after',
        enters: ['insert new after'],
        build: () => ({ initial: ['b'], anchor: 'a', task: 'c', direction: 'after', position: 1 }),
      },
    ],
  },
  resolve: resolvePlacement,
  reached(input) {
    const existing = input.initial.includes(input.task)
    if (existing && input.direction === 'before') return ['move existing before']
    if (!existing && input.direction === 'after') return ['insert new after']
    return []
  },
  model({ initial, anchor, task, direction }) {
    const pipeline = lastOccurrences(initial)
      .filter((name) => name !== task)
      .flatMap((name) =>
        name !== anchor ? [name] : direction === 'before' ? [task, name] : [name, task]
      )
    return [
      { threw: false, pipeline },
      { threw: false, pipeline },
    ]
  },
  driver(input, observe) {
    setPipeline(input.initial)
    observePlacement(input, 'placement', observe)
    observePlacement(input, 'repeated placement', observe)
  },
  check: (_, trace, expected) => compare(placementLaw, trace, expected),
  calibrations: [
    {
      name: 'drops the placement result',
      law: placementLaw,
      history: { constructed: 'move existing before' },
      corrupt: corruptOrder,
    },
  ],
})

const rejectionLaw = 'rejected placement preserves the pipeline'
oracleProperty({
  id: 'pipeline-placement-rejection',
  owns: ['src/pipeline.ts#before', 'src/pipeline.ts#after'],
  law: {
    statement:
      'For every placement with an absent target, the call throws and preserves the pipeline.',
    authority:
      'docs/guide/api.md, before and after. Decision by Jérémy Chaufourier (GitHub batosai), 2026-12-04.',
    limits: 'The law checks whether an exception occurs and leaves its message unspecified.',
  },
  histories: {
    arbitrary: placementInputs,
    runs: 100,
    fixedSeeds: [20261204],
    states: ['existing task', 'same missing name', 'new task'],
    constructed: [
      {
        name: 'existing task',
        enters: ['existing task'],
        build: () => ({ initial: ['a'], anchor: 'b', task: 'a', direction: 'before', position: 0 }),
      },
      {
        name: 'same missing name',
        enters: ['same missing name'],
        build: () => ({ initial: [], anchor: 'a', task: 'a', direction: 'after', position: 0 }),
      },
      {
        name: 'new task',
        enters: ['new task'],
        build: () => ({ initial: ['a'], anchor: 'b', task: 'c', direction: 'after', position: 0 }),
      },
    ],
  },
  resolve(input) {
    return { ...input, initial: input.initial.filter((task) => task !== input.anchor) }
  },
  reached({ initial, anchor, task }) {
    if (anchor === task) return ['same missing name']
    return [initial.includes(task) ? 'existing task' : 'new task']
  },
  model: ({ initial }) => [{ threw: true, pipeline: lastOccurrences(initial) }],
  driver(input, observe) {
    setPipeline(input.initial)
    observePlacement(input, 'rejected placement', observe)
  },
  check: (_, trace, expected) => compare(rejectionLaw, trace, expected),
  calibrations: [
    {
      name: 'drops a task on rejection',
      law: rejectionLaw,
      history: { constructed: 'new task' },
      corrupt: (trace) => trace.map((item) => ({ ...item, value: { threw: true, pipeline: [] } })),
    },
  ],
})

const selfPlacementLaw = 'self-placement preserves the pipeline'
oracleProperty({
  id: 'pipeline-self-placement',
  owns: ['src/pipeline.ts#before', 'src/pipeline.ts#after'],
  law: {
    statement:
      'For every placement of a present task relative to itself, the call succeeds and preserves the pipeline.',
    authority: 'Decision by Jérémy Chaufourier (GitHub batosai), 2026-12-04.',
    limits: 'Starting lists contain up to thirteen tasks.',
  },
  histories: {
    arbitrary: placementInputs,
    runs: 100,
    fixedSeeds: [20261204],
    states: ['before itself', 'after itself'],
    constructed: [
      {
        name: 'before itself',
        enters: ['before itself'],
        build: () => ({
          initial: ['b', 'c'],
          anchor: 'a',
          task: 'a',
          direction: 'before',
          position: 1,
        }),
      },
      {
        name: 'after itself',
        enters: ['after itself'],
        build: () => ({
          initial: ['b', 'c'],
          anchor: 'a',
          task: 'a',
          direction: 'after',
          position: 1,
        }),
      },
    ],
  },
  resolve(input) {
    return { ...resolvePlacement(input), task: input.anchor }
  },
  reached: (input) => [`${input.direction} itself`],
  model: ({ initial }) => [{ threw: false, pipeline: lastOccurrences(initial) }],
  driver(input, observe) {
    setPipeline(input.initial)
    observePlacement(input, 'self-placement', observe)
  },
  check: (_, trace, expected) => compare(selfPlacementLaw, trace, expected),
  calibrations: [
    {
      name: 'loses the task placed relative to itself',
      law: selfPlacementLaw,
      history: { constructed: 'before itself' },
      corrupt: corruptOrder,
    },
  ],
})

const absentRemovalLaw = 'removing an absent task preserves the pipeline'
oracleProperty({
  id: 'pipeline-absent-removal',
  owns: ['src/pipeline.ts#remove'],
  law: {
    statement: 'For every removal of an absent task, the call throws and preserves the pipeline.',
    authority:
      'docs/guide/api.md, remove. Decision by Jérémy Chaufourier (GitHub batosai), 2026-12-04.',
    limits: 'The law checks whether an exception occurs and leaves its message unspecified.',
  },
  histories: {
    arbitrary: fc.record({ initial: tasks, task: taskName }),
    runs: 100,
    fixedSeeds: [20261204],
    states: ['empty pipeline', 'non-empty pipeline'],
    constructed: [
      {
        name: 'empty pipeline',
        enters: ['empty pipeline'],
        build: () => ({ initial: [], task: 'a' }),
      },
      {
        name: 'non-empty pipeline',
        enters: ['non-empty pipeline'],
        build: () => ({ initial: ['b', 'c'], task: 'a' }),
      },
    ],
  },
  resolve: ({ initial, task }) => ({ initial: initial.filter((name) => name !== task), task }),
  reached: ({ initial }) => [initial.length ? 'non-empty pipeline' : 'empty pipeline'],
  model: ({ initial }) => [{ threw: true, pipeline: lastOccurrences(initial) }],
  driver({ initial, task }, observe) {
    setPipeline(initial)
    observe(
      'absent removal',
      observeMutation(() => remove(task))
    )
  },
  check: (_, trace, expected) => compare(absentRemovalLaw, trace, expected),
  calibrations: [
    {
      name: 'silently removes nothing',
      law: absentRemovalLaw,
      history: { constructed: 'empty pipeline' },
      corrupt: (trace) => trace.map((item) => ({ ...item, value: { threw: false, pipeline: [] } })),
    },
  ],
})

const upload = 'deploy:update_code'
const install = 'deploy:install'
const build = 'deploy:build'
const packaging = 'app:package'
const publish = 'deploy:publish'
const remoteOrder = [upload, install, build, publish]
const containerOrder = [build, upload, install, publish]
const modeOrders = [remoteOrder, containerOrder]
const maintainerDecision = 'Decision by Jérémy Chaufourier (GitHub batosai), 2026-12-04.'

function configureBuildOrder() {
  setPipeline(remoteOrder)
  let container = false
  alternateBefore(upload, build, () => container)
  return (value: boolean) => {
    container = value
  }
}

function placeInOrder(
  order: string[],
  anchor: string,
  task: string,
  direction: 'before' | 'after'
) {
  return order
    .filter((name) => name !== task)
    .flatMap((name) =>
      name !== anchor ? [name] : direction === 'before' ? [task, name] : [name, task]
    )
}

const alternateLaw = 'pipeline changes survive build-mode switches'
const modeChanges = ['before', 'after', 'remove'] as const
oracleProperty({
  id: 'pipeline-build-mode-changes',
  owns: [
    'src/pipeline.ts#alternateBefore',
    'src/pipeline.ts#getPipeline',
    'src/pipeline.ts#before',
    'src/pipeline.ts#after',
    'src/pipeline.ts#remove',
  ],
  law: {
    statement:
      'For every task visible in both build modes, placements and removals affect both orders even when the build mode changes afterward.',
    authority:
      'docs/guide/recipes/nextjs.md, Custom tasks in the build container. ' + maintainerDecision,
    limits:
      'One alternate order, with the Next.js build and upload positions, and tasks shared by both modes.',
  },
  histories: modeChanges.flatMap((change) =>
    [false, true].flatMap((active) =>
      [upload, install, build, publish].map((anchor) => ({ change, active, anchor }))
    )
  ),
  model({ change, anchor }) {
    const changed = modeOrders.map((order) =>
      change === 'remove'
        ? order.filter((task) => task !== anchor)
        : placeInOrder(order, anchor, packaging, change)
    )
    return [...modeOrders, ...changed]
  },
  driver({ change, anchor, active }, observe) {
    try {
      const select = configureBuildOrder()
      observe('remote default', getPipeline())
      select(true)
      observe('container default', getPipeline())
      select(active)
      if (change === 'remove') remove(anchor)
      else placements[change](anchor, packaging)
      select(false)
      observe('remote after change', getPipeline())
      select(true)
      observe('container after change', getPipeline())
    } catch (error) {
      observe('build-mode operation failed', error)
    }
  },
  check: (_, trace, expected) => compare(alternateLaw, trace, expected),
  calibrations: [
    {
      name: 'leaves the alternate pipeline at its default order',
      law: alternateLaw,
      history: { enumerated: 0 },
      corrupt: (trace) =>
        trace.map((item, index) => (index === 3 ? { ...item, value: trace[1]?.value } : item)),
    },
  ],
})

const omissionLaw = 'conditional omissions yield to explicit configuration'
const omissionChanges = [
  'self',
  'restore before',
  'restore after',
  'before anchor',
  'after anchor',
  'remove',
  'replace',
] as const
type OmissionChange = (typeof omissionChanges)[number]

const changeOmission: Record<OmissionChange, () => void> = {
  'self': () => before(install, install),
  'restore before': () => before(upload, install),
  'restore after': () => after(upload, install),
  'before anchor': () => before(install, packaging),
  'after anchor': () => after(install, packaging),
  'remove': () => remove(install),
  'replace': () => setPipeline([install, upload]),
}

function omissionExpectation(order: string[], change: OmissionChange, hidden: boolean) {
  const relative = {
    'self': order,
    'restore before': placeInOrder(order, upload, install, 'before'),
    'restore after': placeInOrder(order, upload, install, 'after'),
    'before anchor': placeInOrder(order, install, packaging, 'before'),
    'after anchor': placeInOrder(order, install, packaging, 'after'),
    'remove': order.filter((name) => name !== install),
    'replace': [install, upload],
  }[change]
  const retainsOmission =
    change === 'self' || change === 'before anchor' || change === 'after anchor'
  return hidden && retainsOmission ? relative.filter((name) => name !== install) : relative
}

oracleProperty({
  id: 'pipeline-conditional-omissions',
  owns: [
    'src/pipeline.ts#omitByDefault',
    'src/pipeline.ts#getPipeline',
    'src/pipeline.ts#before',
    'src/pipeline.ts#after',
    'src/pipeline.ts#remove',
    'src/pipeline.ts#setPipeline',
  ],
  law: {
    statement:
      'For every task omitted by default, self-placement preserves its omission, while explicit placement relative to a different task restores it. Omitted tasks can be anchors or be removed, and replacing the pipeline discards inherited omissions.',
    authority: 'docs/guide/recipes/adonisjs.md, Build location. ' + maintainerDecision,
    limits: 'One conditional omission in the AdonisJS build order, followed by one user change.',
  },
  histories: omissionChanges.flatMap((change) =>
    [false, true].map((active) => ({ change, active }))
  ),
  model({ change }) {
    return [
      remoteOrder,
      containerOrder.filter((name) => name !== install),
      omissionExpectation(remoteOrder, change, false),
      omissionExpectation(containerOrder, change, true),
    ]
  },
  driver({ change, active }, observe) {
    const select = configureBuildOrder()
    let container = false
    const switchMode = (value: boolean) => {
      container = value
      select(value)
    }
    omitByDefault(install, () => container)
    observe('remote default', getPipeline())
    switchMode(true)
    observe('container default', getPipeline())
    switchMode(active)
    changeOmission[change]()
    switchMode(false)
    observe('remote after change', getPipeline())
    switchMode(true)
    observe('container after change', getPipeline())
  },
  check: (_, trace, expected) => compare(omissionLaw, trace, expected),
  calibrations: [
    {
      name: 'keeps the default omission after explicit placement',
      law: omissionLaw,
      history: { enumerated: 2 },
      corrupt: (trace) =>
        trace.map((item, index) =>
          index === 3 ? { ...item, value: containerOrder.filter((name) => name !== install) } : item
        ),
    },
  ],
})

const removalOmissionLaw = 'removed tasks lose their previous omission'

oracleProperty({
  id: 'pipeline-omission-after-removal',
  owns: [
    'src/pipeline.ts#alternateBefore',
    'src/pipeline.ts#getPipeline',
    'src/pipeline.ts#omitByDefault',
    'src/pipeline.ts#remove',
  ],
  law: {
    statement:
      'For every removal of an omitted task, a later recipe registration makes that task visible without its previous omission.',
    authority: 'Decision by Jérémy Chaufourier (GitHub batosai), 2026-12-05.',
    limits:
      'One removed task registered again in the alternate pipeline, with no new omission rule.',
  },
  histories: [upload, build, publish].flatMap((anchor) =>
    [false, true].map((initiallyActive) => ({ anchor, initiallyActive }))
  ),
  model({ anchor, initiallyActive }) {
    const initial = initiallyActive ? containerOrder : remoteOrder
    const baseWithoutInstall = remoteOrder.filter((name) => name !== install)
    return [
      initial.filter((name) => name !== install),
      initial.filter((name) => name !== install),
      placeInOrder(baseWithoutInstall, anchor, install, 'before'),
    ]
  },
  driver({ anchor, initiallyActive }, observe) {
    try {
      const select = configureBuildOrder()
      select(initiallyActive)
      omitByDefault(install, () => true)
      observe('initially omitted', getPipeline())
      remove(install)
      observe('after removal', getPipeline())
      alternateBefore(anchor, install, () => true)
      observe('registered again', getPipeline())
    } catch (error) {
      observe('registration failed', error)
    }
  },
  check: (_, trace, expected) => compare(removalOmissionLaw, trace, expected),
  calibrations: [
    {
      name: 'reapplies the removed omission after registration',
      law: removalOmissionLaw,
      history: { enumerated: 0 },
      corrupt: (trace) =>
        trace.map((item, index) =>
          index === 2 ? { ...item, value: remoteOrder.filter((name) => name !== install) } : item
        ),
    },
  ],
})
