import { test } from '@japa/runner'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { elfPlatform } from '../recipes/native/target.ts'
import { cargoBinary } from '../recipes/laravel_rust.ts'
import { type OciEnv, type Run, R1, scenario } from './helpers/oci_harness.ts'

const ENV = 'APP_ENV=production\nAPP_KEY=base64:c2VjcmV0\nDB_CONNECTION=postgres\n'
const PROJECT = {
  'Cargo.toml': '[package]\nname = "demo"\nversion = "0.1.0"\n\n[lib]\nname = "app"\n',
  'src/main.rs': 'fn main() {}\n',
  'resources/views/app.html': '<div id="app"></div>',
  'package.json': '{"scripts":{"build":"vp build"}}',
  'package-lock.json': '{}',
}

async function sharedEnv(env: OciEnv) {
  await mkdir(join(env.deployPath('web'), 'shared'), { recursive: true })
  await writeFile(join(env.deployPath('web'), 'shared', '.env'), ENV)
}

type Logged = Run['calls'][number] & { env?: Record<string, string> }
const tool = (run: Run, bin: string) => run.calls.filter((call) => call.bin === bin) as Logged[]

test.group('laravel_rust', () => {
  test('uploads project files packaged in the native build container', async ({ assert }) => {
    await scenario(
      {
        recipe: './container_build_tasks',
        deploy: true,
        files: PROJECT,
        setup: sharedEnv,
        remove: ['laravel:migrate'],
        store: { build: { location: 'container', image: 'builder/rust' } },
        env: { CONTAINER_BUILD_RECIPE: 'laravel_rust' },
      },
      async (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        assert.equal(
          await readFile(
            join(run.env.releasePath('web', R1), 'resources/views', 'generated.txt'),
            'utf8'
          ),
          'prepared\n'
        )
      }
    )
  }).timeout(60_000)

  test('builds in a container with caches and delivers the binary and views', async ({
    assert,
  }) => {
    await scenario(
      {
        recipe: 'laravel_rust',
        deploy: true,
        files: PROJECT,
        setup: sharedEnv,
        remove: ['laravel:migrate'],
        store: {
          build: { location: 'container', image: 'builder/rust' },
        },
      },
      async (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        const build = run.calls.find(
          (call) =>
            call.args[0] === 'run' &&
            call.args.includes('builder/rust') &&
            !call.args.at(-1)?.includes('ldd')
        )!
        for (const volume of [
          'catapult-app-rust-registry:/usr/local/cargo/registry',
          'catapult-app-rust-git:/usr/local/cargo/git',
          'catapult-app-rust-build:/usr/local/cargo/build',
          'catapult-app-rust-target:/cargo-target',
        ]) {
          assert.include(build.args, volume)
        }
        assert.include(build.args, 'CARGO_TARGET_DIR=/cargo-target')
        assert.isTrue(
          run.calls.some(
            (call) =>
              call.args[0] === 'exec' &&
              call.args.at(-1)?.includes('cargo build --release --locked')
          )
        )

        const release = run.env.releasePath('web', R1)
        assert.equal(elfPlatform(await readFile(join(release, 'demo'))), 'linux/amd64')
        assert.isTrue(existsSync(join(release, 'resources', 'views', 'app.html')))
        assert.isTrue(existsSync(join(release, 'public', 'build', 'manifest.json')))
        assert.isFalse(existsSync(join(release, 'Cargo.toml')))
      }
    )
  }).timeout(60_000)

  test('refuses a local build for another platform before building anything', async ({
    assert,
  }) => {
    await scenario(
      {
        recipe: 'laravel_rust',
        deploy: true,
        files: PROJECT,
        setup: sharedEnv,
        remotes: [{ name: 'web', arch: 'riscv64' }],
        store: { build: { location: 'local' } },
      },
      (run) => {
        assert.equal(run.exitCode, 1)
        assert.include(run.stderr, 'rust cannot build linux/riscv64 binaries on this machine')
        assert.lengthOf(tool(run, 'npm'), 0)
        assert.lengthOf(tool(run, 'cargo'), 0)
      }
    )
  }).timeout(60_000)

  test('builds on the server with target/ kept in shared/, then migrates', async ({ assert }) => {
    await scenario(
      {
        recipe: 'laravel_rust',
        deploy: true,
        files: PROJECT,
        setup: sharedEnv,
        store: { build: { location: 'remote', env: { CARGO_BUILD_JOBS: '1' } } },
      },
      async (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        const build = tool(run, 'cargo').find((call) => call.args[0] === 'build')!
        assert.equal(build.side, 'remote-deploy@web')
        assert.deepEqual(build.env, {
          CARGO_TARGET_DIR: join(run.env.deployPath('web'), 'shared', '.cache', 'cargo-target'),
          CARGO_BUILD_JOBS: '1',
        })
        const release = run.env.releasePath('web', R1)
        assert.isTrue(existsSync(join(release, 'demo')))
        assert.deepEqual(
          tool(run, 'app').map((call) => call.args.join(' ')),
          ['migrate --force']
        )
      }
    )
  }).timeout(60_000)

  test('reads the binary name from Cargo.toml, or laravel_rust_bin', async ({ assert }) => {
    assert.equal(cargoBinary('[package]\nname = "example-app"\n'), 'example-app')
    assert.equal(
      cargoBinary('[package]\nname = "pkg"\n\n[[bin]]\nname = "server"\npath = "src/main.rs"\n'),
      'server'
    )
    assert.equal(cargoBinary('[lib]\nname = "app"\n\n[package]\nname = "pkg"\n'), 'pkg')
    assert.isNull(cargoBinary('[workspace]\nmembers = []\n'))

    await scenario(
      {
        recipe: 'laravel_rust',
        deploy: true,
        files: { ...PROJECT, 'Cargo.toml': '[workspace]\nmembers = []\n' },
        setup: sharedEnv,
        store: { build: { location: 'remote' } },
      },
      (run) => {
        assert.equal(run.exitCode, 1)
        assert.include(run.stderr, 'could not read the binary name from Cargo.toml')
      }
    )
  }).timeout(60_000)
})
