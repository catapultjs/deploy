/**
 * Delivery of a locally built binary and its files to the release. Internal to the
 * compiled-language recipes.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { execa } from 'execa'
import type { Host } from '../../src/types.ts'
import type { CatapultLogger } from '../../src/logger.ts'
import { Verbose } from '../../src/enums.ts'
import { q, resolveSshArgs, rsyncSshFlag, ssh } from '../../src/utils.ts'
import { failureOutput } from '../oci/output.ts'
import type { LocalBuild } from './build.ts'

async function rsync(host: Host, args: string[], what: string) {
  await execa('rsync', args, { cwd: process.cwd() }).catch((error: unknown) => {
    throw new Error(
      `[${host.name}] upload of ${what} failed: ${failureOutput(error) || (error as Error).message}`,
      { cause: error }
    )
  })
}

/** Sends the binary and the listed files (relative to the project) to the release. */
export async function upload(
  host: Host,
  build: LocalBuild,
  files: string[],
  release: string,
  logger: CatapultLogger,
  verbose: number
): Promise<void> {
  const missing = files.filter((file) => !existsSync(join(process.cwd(), file)))
  if (missing.length) {
    throw new Error(`[${host.name}] files to deliver not found: ${missing.join(', ')}`)
  }
  const [target] = resolveSshArgs(host)
  const base = ['-az', '-e', rsyncSshFlag(host)]
  if (verbose >= Verbose.NORMAL) {
    logger.step(host.name, `upload ${[build.binary, ...files].join(', ')}`)
  }
  await ssh(host, `mkdir -p ${q(release)}`)
  await rsync(
    host,
    [...base, `${build.out}/${build.binary}`, `${target}:${release}/${build.binary}`],
    build.binary
  )
  if (files.length) {
    await rsync(
      host,
      [...base, '--relative', ...files.map((file) => `./${file}`), `${target}:${release}/`],
      files.join(', ')
    )
  }
  await ssh(host, `set -e\nchmod +x ${q(`${release}/${build.binary}`)}`)
}
