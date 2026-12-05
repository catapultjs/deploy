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
 * Sends the binary, required paths and available optional paths as one tar stream.
 */
export async function upload(
  host: Host,
  build: LocalBuild,
  files: string[],
  optionalFiles: string[],
  release: string,
  logger: CatapultLogger,
  verbose: number,
  source = process.cwd()
): Promise<void> {
  const missing = files.filter((file) => !existsSync(join(source, file)))
  if (missing.length) {
    throw new Error(`[${host.name}] files to deliver not found: ${missing.join(', ')}`)
  }
  const delivered = [...files, ...optionalFiles.filter((file) => existsSync(join(source, file)))]
  const what = [build.binary, ...delivered].join(', ')
  if (verbose >= Verbose.NORMAL) logger.step(host.name, `upload ${what}`)
  const entries = ['-C', build.out, build.binary]
  if (delivered.length) entries.push('-C', source, ...delivered)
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
