import type { Host, Config, Paths } from '../types.ts'
import { Verbose } from '../enums.ts'
import { ssh, scpArgs, scpTarget } from '../utils.ts'
import { uploadDirectory } from '../transfer.ts'
import { $ } from 'execa'
import { logger, type CatapultLogger } from '../logger.ts'
import { posix } from 'node:path'
import { stat } from 'node:fs/promises'

export interface TaskContext {
  readonly host: Host
  readonly paths: Paths
  readonly config: Config
  readonly logger: CatapultLogger
  readonly release: string
}

export type TaskFn = (ctx: TaskContext) => void | Promise<void>

export class TaskRunner {
  #ctx: TaskContext | null = null
  #commands: string[] = []

  get(): TaskContext | null {
    return this.#ctx
  }

  set(ctx: TaskContext): void {
    this.#ctx = ctx
    this.#commands = []
  }

  clear(): void {
    this.#ctx = null
    this.#commands = []
  }

  push(command: string): void {
    if (!this.#ctx) throw new Error('cd() or run() must be called inside a task')
    this.#commands.push(command)
  }

  bin(name: string): string {
    return this.#ctx?.host.bin?.[name] ?? name
  }

  isVerbose(level: Verbose): boolean {
    return (this.#ctx?.config.verbose ?? 0) >= level
  }

  resolve(str: string): string {
    if (!this.#ctx) return str
    const p = this.#ctx.paths
    return str
      .replace(/\{\{release_path\}\}/g, p.release)
      .replace(/\{\{current_path\}\}/g, p.current)
      .replace(/\{\{shared_path\}\}/g, p.shared)
      .replace(/\{\{releases_path\}\}/g, p.releases)
      .replace(/\{\{base_path\}\}/g, p.base)
      .replace(/\{\{release\}\}/g, this.#ctx.release)
  }

  async local(
    command: string,
    options: { cwd?: string; env?: Record<string, string> } = {}
  ): Promise<void> {
    await this.flush()
    if (!this.#ctx) throw new Error('local() must be called inside a task')
    const verbose = this.#ctx.config.verbose ?? Verbose.SILENT
    if (verbose >= Verbose.TRACE) logger.cmd(command)
    const subprocess = $({ shell: true, cwd: options.cwd, env: options.env })`${command}`
    if (verbose >= Verbose.DEBUG) subprocess.stdout?.pipe(process.stdout)
    await subprocess
  }

  async upload(localPath: string, remotePath: string): Promise<void> {
    await this.flush()
    if (!this.#ctx) throw new Error('upload() must be called inside a task')
    const expanded = this.resolve(remotePath)
    const resolved = posix.isAbsolute(expanded)
      ? expanded
      : posix.join(this.#ctx.host.deployPath, expanded)
    const verbose = this.#ctx.config.verbose ?? Verbose.SILENT

    // A missing path goes to scp, which reports it as before.
    const stats = await stat(localPath).catch(() => null)
    if (stats?.isDirectory()) {
      await uploadDirectory(this.#ctx.host, localPath, resolved, verbose >= Verbose.TRACE)
      return
    }

    const args = ['-r', ...scpArgs(this.#ctx.host)]
    const target = `${scpTarget(this.#ctx.host)}:${resolved}`
    if (verbose >= Verbose.TRACE) logger.cmd(`scp ${localPath} ${target}`)
    await $`scp ${args} ${localPath} ${target}`
  }

  async download(remotePath: string, localPath: string): Promise<void> {
    await this.flush()
    if (!this.#ctx) throw new Error('download() must be called inside a task')
    const args = ['-r', ...scpArgs(this.#ctx.host)]
    const expanded = this.resolve(remotePath)
    const resolved = posix.isAbsolute(expanded)
      ? expanded
      : posix.join(this.#ctx.host.deployPath, expanded)
    const source = `${scpTarget(this.#ctx.host)}:${resolved}`

    const verbose = this.#ctx.config.verbose ?? Verbose.SILENT
    if (verbose >= Verbose.TRACE) logger.cmd(`scp ${source} ${localPath}`)

    await $`scp ${args} ${source} ${localPath}`
  }

  async flush(): Promise<void> {
    if (!this.#ctx || this.#commands.length === 0) return
    const cmds = this.#commands.splice(0)
    const verbose = this.#ctx.config.verbose ?? Verbose.SILENT
    if (verbose >= Verbose.TRACE) {
      for (const cmd of cmds) logger.cmd(cmd)
    }
    const subprocess = ssh(this.#ctx.host, ['set -e', ...cmds].join('\n'), { color: true })
    if (verbose >= Verbose.DEBUG) subprocess.stdout?.pipe(process.stdout)
    await subprocess
  }
}
