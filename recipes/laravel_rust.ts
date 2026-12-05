/**
 * TYPE: native
 * DESCRIPTION:
 * Deploys a Laravel Rust application: the binary is built on the server, locally,
 * or in a local container. Catapult delivers it with the public assets and views,
 * then runs migrations. Add a process manager to restart the application (recipes/systemd).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { get } from '../index.ts'
import './laravel_native/index.ts'
import { BINARY_NAME_PATTERN, nativeBuild, setToolchain, type Target } from './native/config.ts'
import { localPlatform } from './native/target.ts'

const CONTAINER_TARGET = '/cargo-target'

function usesMusl(): boolean {
  return nativeBuild().static ?? get<boolean>('laravel_rust_musl', false)
}

function cargoTarget(target: Target, musl: boolean): string | undefined {
  const libc = musl ? 'musl' : target.libc === 'gnu' ? 'gnu' : null
  if (!libc) return
  if (target.platform === 'linux/arm64') return `aarch64-unknown-linux-${libc}`
  if (target.platform === 'linux/amd64') return `x86_64-unknown-linux-${libc}`
}

/** Binary name of a Cargo manifest: its first [[bin]] target, else the package name. */
export function cargoBinary(manifest: string): string | null {
  const sections = manifest.split(/^\s*(?=\[)/m)
  const named = (header: RegExp) => {
    const section = sections.find((item) => header.test(item))
    return section ? (/^\s*name\s*=\s*"([^"]+)"/m.exec(section)?.[1] ?? null) : null
  }
  return named(/^\[\[bin\]\]/) ?? named(/^\[package\]/)
}

function cargoBinaryName(): string {
  const configured = get<string | undefined>('laravel_rust_bin')
  const name =
    configured ?? cargoBinary(readFileSync(join(process.cwd(), 'Cargo.toml'), 'utf8')) ?? ''
  if (!BINARY_NAME_PATTERN.test(name)) {
    throw new Error(
      configured
        ? 'laravel_rust_bin must be a binary name'
        : 'could not read the binary name from Cargo.toml: set laravel_rust_bin'
    )
  }
  return name
}

setToolchain({
  name: 'rust',
  get binary() {
    return nativeBuild().binary ?? cargoBinaryName()
  },
  // The root view (resources/views/app.html) is read at runtime.
  optionalFiles: ['public', 'resources/views', 'bootstrap/ssr'],
  image: 'rust:1.99-bookworm',
  check: ['cargo', '--version'],
  crossCompiles: (target) => cargoTarget(target, usesMusl()) !== undefined,
  localUsesHostLibc: () => !usesMusl(),
  containerCaches: {
    registry: '/usr/local/cargo/registry',
    git: '/usr/local/cargo/git',
    build: '/usr/local/cargo/build',
    target: CONTAINER_TARGET,
  },
  remoteCaches: { CARGO_TARGET_DIR: 'cargo-target' },
  build(target, location, compiler = 'cargo') {
    const name = cargoBinaryName()
    const config = nativeBuild()
    const output = config.binary ?? name
    const requireStatic = config.static === true
    const musl = requireStatic || (location === 'local' && usesMusl())
    const triple =
      musl || (location === 'local' && target.platform !== localPlatform())
        ? cargoTarget(target, musl)
        : undefined
    if (musl && !triple) {
      throw new Error('musl builds require a Linux x64 or ARM64 server')
    }
    const targetArgs = triple
      ? ` --target ${triple} --target-dir "\${CARGO_TARGET_DIR:-target}"`
      : ''
    const release = triple ? `${triple}/release` : 'release'
    const build = `${compiler} build --release --locked${targetArgs}`
    const compile = requireStatic
      ? `(${build} || { echo "Check that the Rust target ${triple} and any required musl C toolchain are installed in the build environment." >&2; exit 1; })`
      : build
    const command = `${compile} && cp "\${CARGO_TARGET_DIR:-target}/${release}/${name}" "$CATAPULT_OUT/${output}"`
    // In a container, target/ lives in a cache volume, not in the project.
    return location === 'container'
      ? { command, env: { CARGO_TARGET_DIR: CONTAINER_TARGET }, requireStatic }
      : { command, requireStatic }
  },
})
