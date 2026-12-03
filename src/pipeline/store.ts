import type { TaskName } from '../types.ts'

export class PipelineStore {
  #pipeline: string[] = []
  #omissions = new Map<string, () => boolean>()
  #alternate?: { tasks: string[]; active: () => boolean }

  alternateBefore(existing: TaskName, task: TaskName, active: () => boolean): void {
    const tasks = [...this.#pipeline]
    this.#placeIn(tasks, existing, task, 0)
    this.#alternate = { tasks, active }
  }

  omitByDefault(task: TaskName, when: () => boolean): void {
    this.#omissions.set(task, when)
  }

  get(): string[] {
    const tasks = this.#alternate?.active() ? this.#alternate.tasks : this.#pipeline
    return tasks.filter((name) => !this.#omissions.get(name)?.())
  }

  init(tasks: TaskName[]): void {
    this.#alternate = undefined
    this.#omissions.clear()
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
    this.#placeIn(this.#pipeline, existing, newTask, offset)
    if (this.#alternate) this.#placeIn(this.#alternate.tasks, existing, newTask, offset)
    if (existing !== newTask) this.#omissions.delete(newTask)
  }

  #placeIn(tasks: string[], existing: TaskName, newTask: TaskName, offset: number): void {
    if (!tasks.includes(existing)) throw new Error(`Task "${existing}" not found in pipeline`)
    if (existing === newTask) return
    const previous = tasks.indexOf(newTask)
    if (previous !== -1) tasks.splice(previous, 1)
    tasks.splice(tasks.indexOf(existing) + offset, 0, newTask)
  }

  has(name: TaskName): boolean {
    return this.#pipeline.includes(name)
  }

  remove(name: TaskName): void {
    const idx = this.#pipeline.indexOf(name)
    if (idx === -1) throw new Error(`Task "${name}" not found in pipeline`)
    this.#pipeline.splice(idx, 1)
    this.#omissions.delete(name)
    if (this.#alternate) this.#alternate.tasks.splice(this.#alternate.tasks.indexOf(name), 1)
  }
}
