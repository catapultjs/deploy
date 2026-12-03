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
 * The model derives order from last occurrences and the desired neighbors.
 * The driver reads the whole list after each call, so losing a task during a
 * rejected placement is observable even when the expected exception occurs.
 * Histories vary the starting order, task names and placement direction.
 * These tests observe pipeline state and leave task execution to other tests.
 */
import { differs, oracleProperty, pass, type Observation } from '@tanstack/oracles'
import fc from 'fast-check'
import { after, before, getPipeline, remove, setPipeline } from '../src/pipeline.ts'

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
