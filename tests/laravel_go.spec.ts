import { test } from '@japa/runner'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { elfPlatform } from '../recipes/native/target.ts'
import { goArch } from '../recipes/laravel_go.ts'
import { type OciEnv, type Run, R1, scenario } from './helpers/oci_harness.ts'

const ENV = 'APP_ENV=production\nAPP_KEY=base64:c2VjcmV0\nDATABASE_URL=postgres://db/app\n'
const PROJECT = {
  'main.go': 'package main\n',
  'package.json': '{"scripts":{"build":"vp build"}}',
  'package-lock.json': '{}',
}
const WITHOUT_MIGRATIONS = { remove: ['laravel:migrate'] }

/** Shared .env of every host. */
const sharedEnv =
  (content = ENV) =>
  async (env: OciEnv) => {
    for (const host of ['web', 'web1', 'web2']) {
      await mkdir(join(env.deployPath(host), 'shared'), { recursive: true })
      await writeFile(join(env.deployPath(host), 'shared', '.env'), content)
    }
  }

type Logged = Run['calls'][number] & { env?: Record<string, string> }
const tool = (run: Run, bin: string) => run.calls.filter((call) => call.bin === bin) as Logged[]

test.group('laravel_go — builds', () => {
  test('uploads project files packaged in the native build container', async ({ assert }) => {
    await scenario(
      {
        recipe: './container_build_tasks',
        deploy: true,
        files: PROJECT,
        setup: sharedEnv(),
        ...WITHOUT_MIGRATIONS,
        store: { build: { location: 'container', image: 'builder/go' } },
        env: { CONTAINER_BUILD_RECIPE: 'laravel_go' },
      },
      async (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        assert.equal(
          await readFile(join(run.env.releasePath('web', R1), 'public', 'generated.txt'), 'utf8'),
          'prepared\n'
        )
      }
    )
  }).timeout(60_000)

  test('verifies static Go binaries in remote and container builds', async ({ assert }) => {
    for (const location of ['remote', 'container']) {
      const options = {
        recipe: 'laravel_go',
        deploy: true,
        files: PROJECT,
        setup: sharedEnv(),
        remove: ['laravel:migrate'],
        store: { build: { location, static: true, image: 'builder/golang' } },
        env: { FAKE_NATIVE_ELF: '1', FAKE_IMAGE_LDD: 'ldd (GNU libc) 2.44' },
      }
      await scenario(options, (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        assert.equal(
          tool(run, 'go').find((call) => call.args[0] === 'build')?.env?.CGO_ENABLED,
          '0'
        )
        assert.isTrue(existsSync(join(run.env.deployPath('web'), 'current')))
      })
      await scenario({ ...options, env: { ...options.env, FAKE_GO_DYNAMIC: '1' } }, (run) => {
        assert.equal(run.exitCode, 1)
        assert.include(run.stderr, 'expected a statically linked Linux binary')
        assert.isFalse(existsSync(join(run.env.deployPath('web'), 'current')))
      })
    }
  }).timeout(60_000)

  test('deploys a renamed Go binary in every build location', async ({ assert }) => {
    for (const location of ['local', 'container', 'remote']) {
      await scenario(
        {
          recipe: 'laravel_go',
          deploy: true,
          files: PROJECT,
          setup: sharedEnv(),
          remove: location === 'remote' ? [] : ['laravel:migrate'],
          store: { build: { location, binary: 'web-server', image: 'builder/golang' } },
        },
        (run) => {
          assert.equal(run.exitCode, 0, run.stderr)
          const release = run.env.releasePath('web', R1)
          assert.isTrue(existsSync(join(release, 'web-server')), location)
          assert.isFalse(existsSync(join(release, 'app')), location)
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

  test('builds in a container and delivers the binary with the assets', async ({ assert }) => {
    await scenario(
      {
        recipe: 'laravel_go',
        deploy: true,
        files: PROJECT,
        setup: sharedEnv(),
        ...WITHOUT_MIGRATIONS,
        store: { build: { location: 'container', image: 'builder/golang' } },
      },
      async (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        // Assets are built once, locally: static output for every platform.
        assert.deepEqual(
          tool(run, 'npm').map((call) => `${call.side} ${call.args.join(' ')}`),
          ['local ci', 'local run build']
        )
        const build = run.calls.find(
          (call) =>
            call.args[0] === 'run' &&
            call.args.includes('builder/golang') &&
            !call.args.at(-1)?.includes('ldd')
        )!
        assert.include(build.args, 'catapult-app-go-mod:/go/pkg/mod')
        assert.include(build.args, 'catapult-app-go-build:/root/.cache/go-build')

        const release = run.env.releasePath('web', R1)
        assert.equal(elfPlatform(await readFile(join(release, 'app'))), 'linux/amd64')
        assert.isTrue(existsSync(join(release, 'public', 'build', 'manifest.json')))
        // The source code is not delivered with a local or container build.
        assert.isFalse(existsSync(join(release, 'main.go')))

        // The recipe chooses no process manager: the configuration adds one.
        assert.isFalse(
          run.calls.some((call) => call.bin === 'systemctl' && call.args[0] === 'restart')
        )
      }
    )
  }).timeout(60_000)

  test('cross-compiles locally without cgo', async ({ assert }) => {
    await scenario(
      {
        recipe: 'laravel_go',
        deploy: true,
        files: { ...PROJECT, 'public/robots.txt': 'User-agent: *\n' },
        setup: sharedEnv(),
        remotes: [{ name: 'web', arch: 'aarch64' }],
        remove: ['laravel:assets', 'laravel:migrate'],
        store: { build: { location: 'local', env: { GOFLAGS: '-trimpath' } } },
      },
      async (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        assert.lengthOf(tool(run, 'npm'), 0)
        assert.lengthOf(tool(run, 'app'), 0)
        const [build] = tool(run, 'go').filter((call) => call.args[0] === 'build')
        assert.equal(build.side, 'local')
        assert.deepInclude(build.env, {
          GOOS: 'linux',
          GOARCH: 'arm64',
          CGO_ENABLED: '0',
          GOFLAGS: '-trimpath',
        })
        const binary = await readFile(join(run.env.releasePath('web', R1), 'app'))
        assert.equal(elfPlatform(binary), 'linux/arm64')
      }
    )
  }).timeout(60_000)

  test('builds locally without cgo when the server has an older glibc', async ({ assert }) => {
    await scenario(
      {
        recipe: 'laravel_go',
        deploy: true,
        files: PROJECT,
        setup: sharedEnv(),
        ...WITHOUT_MIGRATIONS,
        remotes: [{ name: 'web', arch: process.arch === 'arm64' ? 'aarch64' : 'x86_64' }],
        env: {
          FAKE_LOCAL_LDD: 'ldd (GNU libc) 2.44',
          FAKE_LDD: 'ldd (GNU libc) 2.43',
        },
        store: { build: { location: 'local', static: true }, laravel_go_cgo: true },
      },
      (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        const build = tool(run, 'go').find((call) => call.args[0] === 'build')
        assert.equal(build?.env?.CGO_ENABLED, '0')
      }
    )
  }).timeout(60_000)

  test('supports cgo with either local build option', async ({ assert }) => {
    const stores = [
      { build: { location: 'local' }, laravel_go_cgo: true },
      { build: { location: 'local', static: false }, laravel_go_cgo: false },
    ]
    for (const store of stores) {
      await scenario(
        {
          recipe: 'laravel_go',
          deploy: true,
          files: PROJECT,
          setup: sharedEnv(),
          ...WITHOUT_MIGRATIONS,
          store,
        },
        (run) => {
          assert.equal(run.exitCode, 0, run.stderr)
          const build = tool(run, 'go').find((call) => call.args[0] === 'build')
          assert.equal(build?.env?.CGO_ENABLED, '1')
        }
      )
    }
  }).timeout(60_000)

  test('builds on the server from the delivered code, then migrates', async ({ assert }) => {
    await scenario(
      {
        recipe: 'laravel_go',
        deploy: true,
        files: PROJECT,
        setup: sharedEnv(),
        remotes: [{ name: 'web1' }, { name: 'web2' }],
        store: { build: { location: 'remote' } },
      },
      async (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        for (const host of ['web1', 'web2']) {
          const release = run.env.releasePath(host, R1)
          assert.isTrue(existsSync(join(release, 'main.go')), 'code delivered')
          const build = tool(run, 'go').find(
            (call) => call.side === `remote-deploy@${host}` && call.args[0] === 'build'
          )!
          assert.equal(build.cwd, release)
          assert.equal(
            build.env?.GOCACHE,
            join(run.env.deployPath(host), 'shared', '.cache', 'go-build')
          )
          assert.isTrue(
            tool(run, 'npm').some(
              (call) => call.side === `remote-deploy@${host}` && call.args[0] === 'run'
            )
          )
        }
        const migrations = tool(run, 'app').map((call) => `${call.side} ${call.args.join(' ')}`)
        assert.deepEqual(migrations, [
          'remote-deploy@web1 migrate --force',
          'remote-deploy@web2 migrate --force',
        ])
        assert.equal(tool(run, 'app')[0].cwd, run.env.releasePath('web1', R1))
      }
    )
  }).timeout(60_000)

  test('delivers the Inertia SSR bundle when it was built', async ({ assert }) => {
    await scenario(
      {
        recipe: 'laravel_go',
        deploy: true,
        files: { ...PROJECT, 'bootstrap/ssr/app.js': 'export {}\n' },
        setup: sharedEnv(),
        ...WITHOUT_MIGRATIONS,
        store: { build: { location: 'local' } },
      },
      (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        const release = run.env.releasePath('web', R1)
        assert.isTrue(existsSync(join(release, 'bootstrap', 'ssr', 'app.js')))
      }
    )
  }).timeout(60_000)

  test('maps OCI platforms to Go architectures', ({ assert }) => {
    assert.deepEqual(goArch('linux/amd64'), { GOARCH: 'amd64' })
    assert.deepEqual(goArch('linux/arm64'), { GOARCH: 'arm64' })
    assert.deepEqual(goArch('linux/arm/v7'), { GOARCH: 'arm', GOARM: '7' })
  })
})

test.group('laravel_go — checks', () => {
  test('checks the environment file', async ({ assert }) => {
    const cases: [Parameters<typeof scenario>[0], string][] = [
      [{}, '.env not found'],
      [{ setup: sharedEnv('APP_ENV=production\n') }, 'APP_KEY is not set'],
      [{ store: { laravel_migrate: false }, setup: sharedEnv() }, 'laravel_migrate was removed'],
      [
        {
          ...WITHOUT_MIGRATIONS,
          store: { build: { location: 'local' } },
          setup: sharedEnv(),
          env: { FAKE_NPM_FAIL: '1' },
        },
        'asset build failed: vite: build failed',
      ],
    ]
    for (const [options, message] of cases) {
      await scenario({ recipe: 'laravel_go', deploy: true, files: PROJECT, ...options }, (run) => {
        assert.equal(run.exitCode, 1, message)
        assert.include(run.stderr, message)
      })
    }
  }).timeout(120_000)

  test('warns when APP_ENV is not production', async ({ assert }) => {
    await scenario(
      {
        recipe: 'laravel_go',
        tasks: ['laravel:check'],
        setup: sharedEnv('APP_ENV=local\nAPP_KEY=base64:c2VjcmV0\n'),
      },
      (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        assert.include(run.stdout, 'APP_ENV is local')
      }
    )
  }).timeout(60_000)
})
