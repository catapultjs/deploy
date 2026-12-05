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
  test('deploys an API without frontend directories in local and container builds', async ({
    assert,
  }) => {
    for (const location of ['local', 'container']) {
      await scenario(
        {
          recipe: 'laravel_rust',
          deploy: true,
          files: { 'Cargo.toml': PROJECT['Cargo.toml'], 'src/main.rs': PROJECT['src/main.rs'] },
          setup: sharedEnv,
          remove: ['laravel:assets', 'laravel:migrate'],
          remotes: [{ name: 'web', arch: process.arch === 'arm64' ? 'aarch64' : 'x86_64' }],
          store: { build: { location, image: 'builder/rust' } },
        },
        (run) => {
          assert.equal(run.exitCode, 0, run.stderr)
          const release = run.env.releasePath('web', R1)
          assert.isTrue(existsSync(join(release, 'demo')))
          assert.isFalse(existsSync(join(release, 'public')))
          assert.isFalse(existsSync(join(release, 'resources', 'views')))
        }
      )
    }
  }).timeout(60_000)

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
        assert.equal(
          await readFile(
            join(run.env.releasePath('web', R1), 'bootstrap/ssr/generated.txt'),
            'utf8'
          ),
          'prepared\n'
        )
      }
    )
  }).timeout(60_000)

  test('verifies static Rust binaries in remote and container builds', async ({ assert }) => {
    for (const location of ['remote', 'container']) {
      const options = {
        recipe: 'laravel_rust',
        deploy: true,
        files: PROJECT,
        setup: sharedEnv,
        remove: ['laravel:migrate'],
        store: { build: { location, static: true, image: 'builder/rust' } },
        env: { FAKE_NATIVE_ELF: '1', FAKE_IMAGE_LDD: 'ldd (GNU libc) 2.44' },
      }
      await scenario(options, (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        assert.include(
          tool(run, 'cargo').find((call) => call.args[0] === 'build')?.args,
          'x86_64-unknown-linux-musl'
        )
        assert.isTrue(existsSync(join(run.env.deployPath('web'), 'current')))
      })
      await scenario({ ...options, env: { ...options.env, FAKE_CARGO_DYNAMIC: '1' } }, (run) => {
        assert.equal(run.exitCode, 1)
        assert.include(run.stderr, 'expected a statically linked Linux binary')
        assert.isFalse(existsSync(join(run.env.deployPath('web'), 'current')))
      })
    }
  }).timeout(60_000)

  test('deploys a renamed Rust binary in every build location', async ({ assert }) => {
    for (const location of ['local', 'container', 'remote']) {
      await scenario(
        {
          recipe: 'laravel_rust',
          deploy: true,
          files: PROJECT,
          setup: sharedEnv,
          remove: location === 'remote' ? [] : ['laravel:migrate'],
          store: { build: { location, binary: 'web-server', image: 'builder/rust' } },
        },
        (run) => {
          assert.equal(run.exitCode, 0, run.stderr)
          const release = run.env.releasePath('web', R1)
          assert.isTrue(existsSync(join(release, 'web-server')), location)
          assert.isFalse(existsSync(join(release, 'demo')), location)
          if (location === 'remote') {
            assert.deepEqual(
              tool(run, 'app').map((call) => call.args.join(' ')),
              ['migrate --force']
            )
          }
        }
      )
    }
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

  test('cross-compiles locally and delivers the binary from Cargo’s target directory', async ({
    assert,
  }) => {
    const arm = process.arch !== 'arm64'
    const platform = arm ? 'linux/arm64' : 'linux/amd64'
    const triple = arm ? 'aarch64-unknown-linux-gnu' : 'x86_64-unknown-linux-gnu'
    await scenario(
      {
        recipe: 'laravel_rust',
        deploy: true,
        files: PROJECT,
        setup: sharedEnv,
        remove: ['laravel:migrate'],
        remotes: [{ name: 'web', arch: arm ? 'aarch64' : 'x86_64' }],
        store: {
          build: { location: 'local', static: false, env: { CARGO_TARGET_DIR: 'cargo output' } },
          laravel_rust_musl: true,
        },
      },
      async (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        const build = tool(run, 'cargo').find((call) => call.args[0] === 'build')!
        assert.equal(build.side, 'local')
        assert.deepEqual(build.args.slice(0, 5), [
          'build',
          '--release',
          '--locked',
          '--target',
          triple,
        ])
        assert.equal(build.env?.CARGO_TARGET_DIR, 'cargo output')
        assert.equal(
          elfPlatform(await readFile(join(run.env.releasePath('web', R1), 'demo'))),
          platform
        )
      }
    )
  }).timeout(60_000)

  test('builds a static musl binary locally with a newer glibc than the server', async ({
    assert,
  }) => {
    const arm = process.arch === 'arm64'
    const triple = arm ? 'aarch64-unknown-linux-musl' : 'x86_64-unknown-linux-musl'
    const options = {
      recipe: 'laravel_rust',
      deploy: true,
      files: PROJECT,
      setup: sharedEnv,
      remove: ['laravel:migrate'],
      remotes: [{ name: 'web', arch: arm ? 'aarch64' : 'x86_64' }],
      env: { FAKE_LOCAL_LDD: 'ldd (GNU libc) 2.44', FAKE_LDD: 'ldd (GNU libc) 2.43' },
      store: { build: { location: 'local', static: true } },
    }

    await scenario(options, async (run) => {
      assert.equal(run.exitCode, 0, run.stderr)
      const build = tool(run, 'cargo').find((call) => call.args[0] === 'build')
      assert.deepEqual(build?.args.slice(0, 5), [
        'build',
        '--release',
        '--locked',
        '--target',
        triple,
      ])
      assert.isTrue(existsSync(join(run.env.releasePath('web', R1), 'demo')))
    })

    await scenario({ ...options, env: { ...options.env, FAKE_CARGO_DYNAMIC: '1' } }, (run) => {
      assert.equal(run.exitCode, 1)
      assert.include(run.stderr, 'expected a statically linked Linux binary')
      assert.isFalse(existsSync(join(run.env.releasePath('web', R1), 'demo')))
    })

    await scenario(
      {
        ...options,
        store: { build: { location: 'local' }, laravel_rust_musl: true },
        env: { ...options.env, FAKE_CARGO_DYNAMIC: '1' },
      },
      (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        const build = tool(run, 'cargo').find((call) => call.args[0] === 'build')
        assert.equal(build?.args[4], triple)
      }
    )
  }).timeout(60_000)

  test('refuses a local build for an unsupported platform before building anything', async ({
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
