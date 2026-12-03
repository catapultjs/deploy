import { logger } from '../logger.ts'
import type { TaskContext } from './runner.ts'

export interface BuildContainer {
  output: string
  exec(command: string, cwd?: string): Promise<void>
  close(): Promise<void>
}

const deploying = new Set<string>()

export function startBuildScope(ctx: Pick<TaskContext, 'release' | 'host'>): void {
  deploying.add(key(ctx))
}

export function hasBuildScope(ctx: Pick<TaskContext, 'release' | 'host'>): boolean {
  return deploying.has(key(ctx))
}

const sessions = new Map<string, BuildContainer>()

function key(ctx: Pick<TaskContext, 'release' | 'host'>): string {
  return JSON.stringify([ctx.release, ctx.host.name])
}

export function buildContainerFor(ctx: Pick<TaskContext, 'release' | 'host'>) {
  return sessions.get(key(ctx))
}

export function registerBuildContainer(ctx: TaskContext, session: BuildContainer): void {
  sessions.set(key(ctx), session)
}

export async function closeBuildContainer(
  ctx: Pick<TaskContext, 'release' | 'host'>
): Promise<void> {
  const id = key(ctx)
  deploying.delete(id)
  const session = sessions.get(id)
  sessions.delete(id)
  try {
    await session?.close()
  } catch (error) {
    logger.warning(`Failed to clean up the build container: ${(error as Error).message}`, {
      prefix: ctx.host.name,
    })
  }
}
