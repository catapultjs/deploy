/**
 * Node.js version requirements (`engines.node`) of a project and of its framework,
 * checked against the Node.js of the server before building. Internal to the Node.js
 * recipes.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { satisfies as semverSatisfies, valid, validRange } from 'semver'
import type { Host } from '../../src/types.ts'
import type { CatapultLogger } from '../../src/logger.ts'
import { q, ssh } from '../../src/utils.ts'

/** Returns null when the version or range cannot be interpreted as npm semver. */
export function satisfies(version: string, range: string): boolean | null {
  if (!valid(version) || validRange(range) === null) return null
  return semverSatisfies(version, range)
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
  const version = valid(stdout.trim())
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
