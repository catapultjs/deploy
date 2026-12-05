/**
 * Configuration of the native builds (compiled binaries) and the toolchain a recipe
 * registers. Internal to the compiled-language recipes: not a public API yet.
 */
import { get } from '../../index.ts'
import { ENGINES, type Engine } from '../oci/config.ts'

export type BuildLocation = 'remote' | 'local' | 'container'

export interface NativeBuildConfig {
  /** Where the binary is built: on each server, on this machine, or in a local container. */
  location: BuildLocation
  /** File name of the binary placed in the release. */
  binary?: string
  /** Explicitly selects static or toolchain-native linking for a native build. */
  static?: boolean
  /** Builder image for `container`; defaults to the toolchain image. */
  image?: string
  /** Local engine for `container`; detected when absent. */
  engine?: Engine
  /** Extra environment of the build, e.g. GOFLAGS=-p=1 on a server short of memory. */
  env?: Record<string, string>
}

/** Platform a binary is built for, as seen on the server. */
export interface Target {
  /** OCI platform, e.g. linux/amd64. */
  platform: string
  /** `uname -m` of the server, e.g. x86_64. */
  arch: string
  libc: 'gnu' | 'musl' | 'unknown'
  /** glibc version of the server, e.g. 2.36; null when not glibc. */
  glibc: string | null
}

export interface BuildCommand {
  /** Shell command run in the project directory. It writes the binary in $CATAPULT_OUT. */
  command: string
  env?: Record<string, string>
  /** Require a Linux executable without a dynamic loader. */
  requireStatic?: boolean
}

/**
 * What a compiled-language recipe tells the native layer: how to build, with which
 * image and caches, and which files to deliver next to the binary.
 */
export interface Toolchain {
  /** Short name used in messages and cache volume names, e.g. go. */
  name: string
  /** Binary file name written in $CATAPULT_OUT, e.g. app. */
  binary: string
  /** Paths relative to the project delivered next to the binary (local and container builds). */
  files?: string[]
  /** Project paths delivered only when present in the build workspace. */
  optionalFiles?: string[]
  /** Default builder image, e.g. golang:1.27-bookworm. */
  image: string
  /** Executable and arguments proving the toolchain is installed, e.g. ['go', 'version']. */
  check: [executable: string, ...args: string[]]
  /** Whether a local build can target another OS or architecture. */
  crossCompiles: boolean | ((target: Target) => boolean)
  /** Whether a native local build depends on the build machine's libc. Defaults to true. */
  localUsesHostLibc?(env: Record<string, string>): boolean
  /** Builder cache volumes: name suffix to path in the container. */
  containerCaches: Record<string, string>
  /** Environment variables pointing to cache directories under `shared/.cache` on the server. */
  remoteCaches: Record<string, string>
  /** The optional compiler is the shell-quoted executable resolved for a remote host. */
  build(target: Target, location: BuildLocation, compiler?: string): BuildCommand
}

let registered: Toolchain | null = null

export function setToolchain(value: Toolchain): void {
  registered = value
}

export function toolchain(): Toolchain {
  if (!registered)
    throw new Error('no native toolchain registered: import a compiled-language recipe')
  return registered
}

const IMAGE_PATTERN = /^[a-z0-9][a-z0-9._/:@-]*$/
export const BINARY_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/

export function nativeBuild(): NativeBuildConfig {
  const value = get<Partial<NativeBuildConfig> | undefined>('build', {})
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('build must be an object')
  }
  // build_default_location: set by the deprecated *_local recipes, not documented.
  const location = value.location ?? get<BuildLocation>('build_default_location', 'remote')
  if (!['remote', 'local', 'container'].includes(location)) {
    throw new Error('build.location must be one of: remote, local, container')
  }
  if (
    value.binary !== undefined &&
    (typeof value.binary !== 'string' || !BINARY_NAME_PATTERN.test(value.binary))
  ) {
    throw new Error('build.binary must be a binary name')
  }
  if (value.static !== undefined && typeof value.static !== 'boolean')
    throw new Error('build.static must be a boolean')
  if (
    value.image !== undefined &&
    (typeof value.image !== 'string' || !IMAGE_PATTERN.test(value.image))
  ) {
    throw new Error('build.image must be an image reference')
  }
  if (value.engine !== undefined && !ENGINES.includes(value.engine)) {
    throw new Error(`build.engine must be one of: ${ENGINES.join(', ')}`)
  }
  const env = value.env ?? {}
  if (!env || typeof env !== 'object' || Array.isArray(env)) {
    throw new Error('build.env must be an object of strings')
  }
  for (const [name, item] of Object.entries(env)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || typeof item !== 'string') {
      throw new Error(`build.env.${name} must be a string with a valid name`)
    }
  }
  return {
    location,
    binary: value.binary,
    static: value.static,
    image: value.image,
    engine: value.engine,
    env,
  }
}

/** Directory of the local build outputs, one per platform. */
export function outputDir(root: string, platform: string): string {
  return `${root}/.catapult/build/${platform.replaceAll('/', '-')}`
}
