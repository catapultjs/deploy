import type { Host, DeployContext, TaskName } from './types.ts'
import type { CatapultLogger } from './logger.ts'
import { type TaskFn, TaskRunner } from './task/runner.ts'
import { TaskStore } from './task/store.ts'
import type { Verbose } from './enums.ts'
import { buildContainerFor } from './task/container.ts'
import { q } from './utils.ts'

export type { TaskContext } from './task/runner.ts'

const runner = new TaskRunner()
const store = new TaskStore(runner)

export function desc(description: string): void {
  store.describe(description)
}

export function task(name: TaskName, fn: TaskFn): void {
  store.register(name, fn)
}

export function hasTask(name: TaskName): boolean {
  return store.has(name)
}

export function getTasks(): string[] {
  return store.list()
}

export function getTaskDescription(name: TaskName): string {
  return store.getDescription(name)
}

export async function runTask(
  name: TaskName,
  deployCtx: DeployContext,
  host: Host,
  options: { logger?: CatapultLogger } = {}
): Promise<void> {
  return store.run(name, deployCtx, host, options)
}

// ---------------------------------------------------------------------------
// Task DSL
// ---------------------------------------------------------------------------

export function cd(path: string): void {
  runner.push(`cd ${q(runner.resolve(path))}`)
}

export function run(command: string): void {
  runner.push(runner.resolve(command))
}

export function bin(name: string): string {
  return runner.bin(name)
}

export function isVerbose(level: Verbose): boolean {
  return runner.isVerbose(level)
}

export function local(
  command: string,
  options: { cwd?: string; env?: Record<string, string> } = {}
): Promise<void> {
  return runner.local(command, options)
}

export async function container(command: string, options: { cwd?: string } = {}): Promise<void> {
  const ctx = runner.get()
  if (!ctx) throw new Error('container() must be called inside a task')
  const session = buildContainerFor(ctx)
  if (!session) throw new Error('container() requires an active build container')
  await runner.flush()
  await session.exec(command, options.cwd)
}

export function upload(localPath: string, remotePath: string): Promise<void> {
  return runner.upload(localPath, remotePath)
}

export function download(remotePath: string, localPath: string): Promise<void> {
  return runner.download(remotePath, localPath)
}
