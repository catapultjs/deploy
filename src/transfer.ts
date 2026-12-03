/**
 * Transfers of directories and file sets as one compressed tar stream over SSH: far
 * faster than `scp -r` for many small files (node_modules), symbolic links kept, and
 * no rsync needed on either side.
 */
import { basename, win32 } from 'node:path'
import { execa } from 'execa'
import type { Host } from './types.ts'
import { logger } from './logger.ts'
import { q, scpTarget, sshPipe } from './utils.ts'

/**
 * tar of the local machine. On Windows, the bsdtar shipped with the system: the GNU tar
 * of Git Bash reads `C:\...` as a remote host.
 */
export function localTar(): string {
  if (process.platform !== 'win32') return 'tar'
  return win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
}

/**
 * Streams `tar -czf - <entries>` into `tar -xzf -` run in the remote directory set by
 * `target`, a shell snippet assigning `$target`. `entries` are tar arguments: `-C dir`
 * and paths relative to it.
 */
export async function sendTar(
  host: Host,
  entries: string[],
  target: string,
  options: { trace?: boolean } = {}
): Promise<void> {
  const script = `set -eo pipefail\n${target}\nmkdir -p "$target"\ntar -xzf - --no-same-owner -C "$target"`
  // macOS tar would add AppleDouble files and extended attributes Linux tar warns about.
  const macos = process.platform === 'darwin' ? ['--no-mac-metadata', '--no-xattrs'] : []
  const args = [...macos, '-czf', '-', ...entries]
  if (options.trace) {
    logger.cmd(`tar ${args.join(' ')} | ssh ${scpTarget(host)} ${target.replaceAll('\n', '; ')}`)
  }

  const archive = execa(localTar(), args, {
    buffer: { stdout: false },
    env: { COPYFILE_DISABLE: '1' },
  })
  archive.catch(() => {})
  async function* stream() {
    for await (const chunk of archive.stdout!) yield chunk as Uint8Array
    // Surfaces a failed archive even when it closed its output cleanly.
    await archive
  }
  try {
    await sshPipe(host, script, stream())
  } finally {
    archive.kill()
  }
}

/**
 * Sends a directory with the destination rules of `scp -r`: `dir/.` fills the remote
 * directory, `dir` goes into it as `<remote>/dir` when it exists, or becomes it otherwise.
 */
export async function uploadDirectory(
  host: Host,
  localPath: string,
  remotePath: string,
  trace: boolean
): Promise<void> {
  const name = basename(localPath)
  const target =
    name === '.' || name === ''
      ? `target=${q(remotePath)}`
      : `target=${q(remotePath)}\nif [ -d "$target" ]; then target="$target"/${q(name)}; fi`
  await sendTar(host, ['-C', localPath, '.'], target, { trace })
}
