/**
 * TYPE: native
 * DESCRIPTION:
 * Deploys a Laravel Rust application: the binary is built on the server or in a local
 * container (locally only on a machine of the server platform), delivered with the
 * public assets and the views, then migrations run. Add a process manager to restart
 * the application (recipes/systemd).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { get } from '../index.ts'
import { deliveredFiles } from './laravel_native/index.ts'
import { setToolchain } from './native/config.ts'

const BIN_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/
const CONTAINER_TARGET = '/cargo-target'

/** Binary name of a Cargo manifest: its first [[bin]] target, else the package name. */
export function cargoBinary(manifest: string): string | null {
  const sections = manifest.split(/^\s*(?=\[)/m)
  const named = (header: RegExp) => {
    const section = sections.find((item) => header.test(item))
    return section ? (/^\s*name\s*=\s*"([^"]+)"/m.exec(section)?.[1] ?? null) : null
  }
  return named(/^\[\[bin\]\]/) ?? named(/^\[package\]/)
}

function binary(): string {
  const configured = get<string | undefined>('laravel_rust_bin')
  const name =
    configured ?? cargoBinary(readFileSync(join(process.cwd(), 'Cargo.toml'), 'utf8')) ?? ''
  if (!BIN_PATTERN.test(name)) {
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
    return binary()
  },
  // The root view (resources/views/app.html) is read at runtime.
  get files() {
    return deliveredFiles(['public', 'resources/views'])
  },
  image: 'rust:1.99-bookworm',
  check: 'cargo --version',
  // Crates with C code (ring, mimalloc, SQLite) need a C toolchain for the target.
  crossCompiles: false,
  containerCaches: {
    registry: '/usr/local/cargo/registry',
    git: '/usr/local/cargo/git',
    build: '/usr/local/cargo/build',
    target: CONTAINER_TARGET,
  },
  remoteCaches: { CARGO_TARGET_DIR: 'cargo-target' },
  build(_target, location) {
    const name = binary()
    const command = `cargo build --release --locked && cp "\${CARGO_TARGET_DIR:-target}/release/${name}" "$CATAPULT_OUT/${name}"`
    // In a container, target/ lives in a cache volume, not in the project.
    return location === 'container'
      ? { command, env: { CARGO_TARGET_DIR: CONTAINER_TARGET } }
      : { command }
  },
})
