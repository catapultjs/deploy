/**
 * Platform of the servers and of the binaries built for them. Internal to the
 * compiled-language recipes.
 */
import type { Host } from '../../src/types.ts'
import { ssh } from '../../src/utils.ts'
import { platformFromArch } from '../oci/config.ts'
import type { Target } from './config.ts'

/** OCI platform of this machine when it runs Linux. */
export function localPlatform(): string | null {
  return process.platform === 'linux' ? platformFromArch(process.arch) : null
}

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

export type ElfReader = (offset: number, length: number) => Promise<Buffer>

/** Checks a little-endian Linux ELF executable's program headers for a dynamic loader. */
export async function elfIsStatic(header: Buffer, read: ElfReader): Promise<boolean> {
  const is64Bit = header[4] === 2
  const headerSize = is64Bit ? 64 : 52
  if (header.length < headerSize || (header[4] !== 1 && !is64Bit) || header[5] !== 1) return false

  const type = header.readUInt16LE(16)
  const programOffset = is64Bit ? header.readBigUInt64LE(32) : BigInt(header.readUInt32LE(28))
  const entrySize = header.readUInt16LE(is64Bit ? 54 : 42)
  const count = header.readUInt16LE(is64Bit ? 56 : 44)
  if (
    (type !== 2 && type !== 3) ||
    programOffset < BigInt(headerSize) ||
    programOffset > BigInt(Number.MAX_SAFE_INTEGER) ||
    entrySize !== (is64Bit ? 56 : 32) ||
    count === 0 ||
    count === 0xffff
  ) {
    return false
  }

  const entries = await read(Number(programOffset), entrySize * count)
  if (entries.length !== entrySize * count) return false
  const address = (buffer: Buffer, offset: number) =>
    is64Bit ? buffer.readBigUInt64LE(offset) : BigInt(buffer.readUInt32LE(offset))
  const entry = address(header, 24)
  if (entry === 0n) return false

  let executableEntry = false
  for (let index = 0; index < entries.length; index += entrySize) {
    const segment = entries.subarray(index, index + entrySize)
    const segmentType = segment.readUInt32LE(0)
    if (segmentType === 3) return false // PT_INTERP
    const fileSize = address(segment, is64Bit ? 32 : 16)
    if (segmentType === 1) {
      const flags = segment.readUInt32LE(is64Bit ? 4 : 24)
      const start = address(segment, is64Bit ? 16 : 8)
      if (flags & 1 && entry >= start && entry < start + fileSize) executableEntry = true
    }
    if (segmentType === 2) {
      const offset = address(segment, is64Bit ? 8 : 4)
      const width = is64Bit ? 16 : 8
      if (
        fileSize === 0n ||
        fileSize % BigInt(width) !== 0n ||
        offset + fileSize > BigInt(Number.MAX_SAFE_INTEGER)
      )
        return false
      let terminated = false
      for (let position = 0; position < Number(fileSize) && !terminated; position += 4096) {
        const length = Math.min(4096, Number(fileSize) - position)
        const dynamic = await read(Number(offset) + position, length)
        if (dynamic.length !== length) return false
        for (let field = 0; field < length; field += width) {
          const tag = address(dynamic, field)
          if (tag === 1n) return false // DT_NEEDED
          if (tag === 0n) {
            terminated = true
            break
          }
        }
      }
      if (!terminated) return false
    }
  }
  return executableEntry
}
