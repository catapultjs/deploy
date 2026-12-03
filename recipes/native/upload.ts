/**
 * Delivery of a locally built binary and its files to the release. Internal to the
 * compiled-language recipes.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Host } from '../../src/types.ts'
import type { CatapultLogger } from '../../src/logger.ts'
import { Verbose } from '../../src/enums.ts'
import { sendTar } from '../../src/transfer.ts'
import { q, ssh } from '../../src/utils.ts'
import { failureOutput } from '../oci/output.ts'
import type { LocalBuild } from './build.ts'

/**
 * Sends the binary and the listed files (relative to the project) to the release, as
 * one tar stream: no rsync needed, on Windows either.
 */
export async function upload(
  host: Host,
  build: LocalBuild,
  files: string[],
  release: string,
  logger: CatapultLogger,
  verbose: number,
  source = process.cwd()
): Promise<void> {
  const missing = files.filter((file) => !existsSync(join(source, file)))
  if (missing.length) {
    throw new Error(`[${host.name}] files to deliver not found: ${missing.join(', ')}`)
  }
  const what = [build.binary, ...files].join(', ')
  if (verbose >= Verbose.NORMAL) logger.step(host.name, `upload ${what}`)
  const entries = ['-C', build.out, build.binary]
  if (files.length) entries.push('-C', source, ...files)
  await sendTar(host, entries, `target=${q(release)}`, {
    trace: verbose >= Verbose.TRACE,
  }).catch((error: unknown) => {
    throw new Error(
      `[${host.name}] upload of ${what} failed: ${failureOutput(error) || (error as Error).message}`,
      { cause: error }
    )
  })
  await ssh(host, `set -e\nchmod +x ${q(`${release}/${build.binary}`)}`)
}
