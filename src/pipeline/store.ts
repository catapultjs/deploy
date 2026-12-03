import type { TaskName } from '../types.ts'

export class PipelineStore {
  #pipeline: string[] = []

  get(): string[] {
    return [...this.#pipeline]
  }

  init(tasks: TaskName[]): void {
    this.#pipeline = []
    for (const task of tasks) {
      if (this.has(task)) this.remove(task)
      this.#pipeline.push(task)
    }
  }

  set(tasks: TaskName[]): void {
    this.init(tasks)
  }

  before(existing: TaskName, newTask: TaskName): void {
    this.#place(existing, newTask, 0)
  }

  after(existing: TaskName, newTask: TaskName): void {
    this.#place(existing, newTask, 1)
  }

  #place(existing: TaskName, newTask: TaskName, offset: number): void {
    if (!this.has(existing)) throw new Error(`Task "${existing}" not found in pipeline`)
    if (existing === newTask) return
    if (this.has(newTask)) this.remove(newTask)
    const idx = this.#pipeline.indexOf(existing)
    this.#pipeline.splice(idx + offset, 0, newTask)
  }

  has(name: TaskName): boolean {
    return this.#pipeline.includes(name)
  }

  remove(name: TaskName): void {
    const idx = this.#pipeline.indexOf(name)
    if (idx === -1) throw new Error(`Task "${name}" not found in pipeline`)
    this.#pipeline.splice(idx, 1)
  }
}
