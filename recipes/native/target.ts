/**
 * Platform of the servers and of the binaries built for them. Internal to the
 * compiled-language recipes.
 */
import type { Host } from '../../src/types.ts'
import { ssh } from '../../src/utils.ts'
import { platformFromArch } from '../oci/config.ts'
import type { Target } from './config.ts'

/** libc family and glibc version from the first line of `ldd --version`. */
export function parseLibc(firstLine: string): Pick<Target, 'libc' | 'glibc'> {
  if (/musl/i.test(firstLine)) return { libc: 'musl', glibc: null }
  const version = /(\d+\.\d+)\s*$/.exec(firstLine.trim())?.[1]
  if (version && /glibc|gnu libc|ldd/i.test(firstLine)) return { libc: 'gnu', glibc: version }
  return { libc: 'unknown', glibc: null }
}

/** Compares two glibc versions: negative when a < b. */
export function compareVersions(a: string, b: string): number {
  const [aMajor = 0, aMinor = 0] = a.split('.').map(Number)
  const [bMajor = 0, bMinor = 0] = b.split('.').map(Number)
  return aMajor - bMajor || aMinor - bMinor
}

const targets = new Map<string, Target>()

/** Platform, libc and glibc version of a server, cached per host. */
export async function targetOf(host: Host): Promise<Target> {
  const cached = targets.get(host.name)
  if (cached) return cached
  const { stdout } = await ssh(
    host,
    `set +e\necho "arch=$(uname -m)"\necho "ldd=$(ldd --version 2>&1 | head -n 1)"`
  )
  const values = Object.fromEntries(
    stdout
      .split('\n')
      .filter((line) => line.includes('='))
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1).trim()])
  )
  const arch = values.arch ?? ''
  if (!arch) throw new Error(`[${host.name}] could not read the server architecture`)
  const target: Target = { platform: platformFromArch(arch), arch, ...parseLibc(values.ldd ?? '') }
  targets.set(host.name, target)
  return target
}

/** OCI platform of an ELF binary, or null when the file is not a Linux ELF executable. */
export function elfPlatform(header: Buffer): string | null {
  if (header.length < 20 || header.readUInt32BE(0) !== 0x7f454c46) return null
  const littleEndian = header[5] === 1
  const machine = littleEndian ? header.readUInt16LE(18) : header.readUInt16BE(18)
  switch (machine) {
    case 0x3e:
      return 'linux/amd64'
    case 0xb7:
      return 'linux/arm64'
    case 0x28:
      return 'linux/arm/v7'
    default:
      return `linux/elf-${machine}`
  }
}
