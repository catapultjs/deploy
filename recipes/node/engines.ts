/**
 * Node.js version requirements (`engines.node`) of a project and of its framework,
 * checked against the Node.js of the server before building. Internal to the Node.js
 * recipes.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Host } from '../../src/types.ts'
import type { CatapultLogger } from '../../src/logger.ts'
import { q, ssh } from '../../src/utils.ts'

type Version = [number, number, number]

function parse(version: string): Version | null {
  const match = /^v?(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?/.exec(version.trim())
  if (!match) return null
  const part = (value?: string) => (value === undefined || /[x*]/.test(value) ? 0 : Number(value))
  return [Number(match[1]), part(match[2]), part(match[3])]
}

function compare(a: Version, b: Version): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
}

/** Whether `version` satisfies one comparator, e.g. `>=24`, `^22.12.0`, `~20.1`, `22.x`. */
function comparator(version: Version, item: string): boolean | null {
  const match = /^(>=|<=|>|<|=|\^|~)?\s*(v?\d+(?:\.(?:\d+|x|\*))?(?:\.(?:\d+|x|\*))?)$/.exec(item)
  if (!match) return item === '*' || item === '' ? true : null
  const [, operator = '', raw] = match
  const bound = parse(raw)
  if (!bound) return null
  const given = raw
    .replace(/^v/, '')
    .split('.')
    .filter((piece) => /^\d+$/.test(piece)).length
  switch (operator) {
    case '>=':
      return compare(version, bound) >= 0
    case '>':
      return compare(version, bound) > 0
    case '<=':
      return compare(version, bound) <= 0
    case '<':
      return compare(version, bound) < 0
    case '^':
      return version[0] === bound[0] && compare(version, bound) >= 0
    case '~':
      return (
        version[0] === bound[0] &&
        (given < 2 || version[1] === bound[1]) &&
        compare(version, bound) >= 0
      )
    default:
      // 22, 22.x, 22.12: a partial version matches every version it prefixes.
      if (given === 1) return version[0] === bound[0]
      if (given === 2) return version[0] === bound[0] && version[1] === bound[1]
      return compare(version, bound) === 0
  }
}

/**
 * Whether a Node.js version satisfies an `engines.node` range: `||` alternatives of
 * space separated comparators. null when the range uses an unsupported syntax.
 */
export function satisfies(version: string, range: string): boolean | null {
  const parsed = parse(version)
  if (!parsed) return null
  let unknown = false
  for (const alternative of range.split('||')) {
    const items = alternative
      .trim()
      .replace(/(>=|<=|>|<|=|\^|~)\s+/g, '$1')
      .split(/\s+/)
      .filter(Boolean)
    const results = (items.length ? items : ['*']).map((item) => comparator(parsed, item))
    if (results.every((result) => result === true)) return true
    if (results.includes(null) && !results.includes(false)) unknown = true
  }
  return unknown ? null : false
}

function readJson(file: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** `engines.node` of the project and of the given packages, from the lockfile or node_modules. */
export function nodeRequirements(cwd: string, packages: string[]): Map<string, string> {
  const requirements = new Map<string, string>()
  const own = readJson(join(cwd, 'package.json'))
  const ownRange = (own?.engines as Record<string, string> | undefined)?.node
  if (ownRange) requirements.set(String(own?.name ?? 'the project'), ownRange)

  // npm records the engines of every dependency in its lockfile; a monorepo keeps it
  // at the root.
  const lockfile = [join(cwd, 'package-lock.json'), join(process.cwd(), 'package-lock.json')]
    .map(readJson)
    .find(Boolean)
  for (const name of packages) {
    const locked = (
      lockfile?.packages as Record<string, { engines?: { node?: string } }> | undefined
    )?.[`node_modules/${name}`]
    const installed = existsSync(join(cwd, 'node_modules', name, 'package.json'))
      ? readJson(join(cwd, 'node_modules', name, 'package.json'))
      : null
    const range =
      locked?.engines?.node ?? (installed?.engines as Record<string, string> | undefined)?.node
    if (range) requirements.set(name, range)
  }
  return requirements
}

/** Version of Node.js on the server, e.g. 24.11.0. */
export async function serverNodeVersion(host: Host): Promise<string> {
  const { stdout } = await ssh(
    host,
    `set +e\n${q(host.bin?.node ?? 'node')} --version 2>/dev/null || true`
  )
  const version = /^v(\d+\.\d+\.\d+)/.exec(stdout.trim())?.[1]
  if (!version) {
    throw new Error(
      `[${host.name}] Node.js was not found on the server: it runs the application and sets the version of the builder image`
    )
  }
  return version
}

/**
 * Refuses to deploy when the Node.js of the server does not satisfy the requirements of
 * the project or of its framework, e.g. AdonisJS 7 on Node.js 22.
 */
export async function checkNodeRequirements(
  host: Host,
  logger: CatapultLogger,
  cwd: string,
  packages: string[]
): Promise<void> {
  const requirements = nodeRequirements(cwd, packages)
  if (!requirements.size) return
  const version = await serverNodeVersion(host)
  for (const [name, range] of requirements) {
    const result = satisfies(version, range)
    if (result === false) {
      throw new Error(
        `[${host.name}] ${name} requires Node.js ${range}, the server runs ${version}`
      )
    }
    if (result === null) {
      logger.warning(
        `could not check the Node.js requirement of ${name} (${range}) against ${version}`,
        {
          prefix: host.name,
        }
      )
    }
  }
}
