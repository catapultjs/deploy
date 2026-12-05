import { test } from '@japa/runner'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pmCommands } from '../src/package_manager.ts'
import { satisfies } from '../recipes/node/engines.ts'
import { type Run, R1, scenario } from './helpers/oci_harness.ts'

const NEXT = {
  'package.json': '{"name":"web","scripts":{"build":"next build"}}',
  'package-lock.json': '{}',
  'next.config.mjs': "export default { output: 'standalone' }\n",
  // Installed on this machine for macOS: must be left untouched.
  'node_modules/native/platform.txt': 'darwin',
}
const ADONIS = {
  'package.json': '{"name":"api","type":"module"}',
  'package-lock.json': '{}',
  'ace.js': '',
  'node_modules/dep/platform.txt': 'darwin',
}

const builderRun = (run: Run) =>
  run.calls.find((call) => call.args[0] === 'run' && !call.args.at(-1)?.includes('ldd'))
const remoteNpm = (run: Run) =>
  run.calls.filter((call) => call.bin === 'npm' && call.side.startsWith('remote'))
const read = (file: string) => readFile(file, 'utf8')

test.group('static site builds', () => {
  test('publishes the generated site with the main Astro, Next.js and Nuxt recipes', async ({
    assert,
  }) => {
    for (const recipe of ['astro', 'nextjs', 'nuxt']) {
      await scenario(
        {
          recipe,
          deploy: true,
          files: { 'private-source.txt': 'project source', '.env': 'APP_ENV=local' },
          store: { build: { location: 'local', static: true, env: { BUILD_ENV_PROBE: 'static' } } },
          env: { FAKE_STATIC_SITE: '1', FAKE_NODE_MISSING: '1' },
        },
        async (run) => {
          assert.equal(run.exitCode, 0, run.stderr)
          const release = run.env.releasePath('web', R1)
          assert.equal(await read(join(release, 'index.html')), '<h1>static</h1>')
          assert.isFalse(existsSync(join(release, 'private-source.txt')))
          assert.isFalse(existsSync(join(release, '.env')))
          assert.lengthOf(remoteNpm(run), 0)
          assert.equal(run.calls.find((call) => call.bin === 'npm')?.buildEnv, 'static')
        }
      )
    }
  }).timeout(60_000)
})

test.group('nextjs — build locations', () => {
  test('runs custom tasks in the Next.js build container and always removes it', async ({
    assert,
  }) => {
    for (const fail of [false, true]) {
      await scenario(
        {
          recipe: './container_build_tasks',
          deploy: true,
          files: NEXT,
          remotes: [{ name: 'web', arch: 'aarch64' }],
          store: { build: { location: 'container' } },
          env: fail ? { FAIL_CONTAINER_TASK: '1' } : {},
        },
        async (run) => {
          assert.equal(run.exitCode === 0, !fail, run.stderr)
          const builder = run.calls.find((call) => call.args.includes('--detach'))
          assert.exists(builder)
          const name = builder!.args[builder!.args.indexOf('--name') + 1]
          assert.isTrue(run.calls.some((call) => call.args.join(' ') === `rm -f ${name}`))
          const output = join(run.env.releasePath('web', R1), 'generated.txt')
          if (fail) assert.isFalse(existsSync(output))
          else assert.equal(await read(output), 'prepared\n')
        }
      )
    }
  }).timeout(60_000)

  test('keeps artifacts for different Node images on the same platform', async ({ assert }) => {
    await scenario(
      {
        recipe: 'nextjs',
        files: NEXT,
        store: { build: { location: 'container' } },
        remotes: [
          { name: 'first', arch: 'aarch64', nodeVersion: 'v22.4.1' },
          { name: 'second', arch: 'aarch64', nodeVersion: 'v24.13.0' },
          { name: 'third', arch: 'aarch64', nodeVersion: 'v22.4.1' },
        ],
        tasks: ['nextjs:prepare', 'deploy:release', 'deploy:update_code'],
      },
      async (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        const builds = run.calls.filter(
          (call) =>
            call.bin === 'podman' &&
            call.args[0] === 'run' &&
            call.args.at(-1)?.includes('CATAPULT_OUT')
        )
        assert.lengthOf(builds, 2)
        for (const [host, major] of [
          ['first', 22],
          ['second', 24],
          ['third', 22],
        ] as const) {
          assert.equal(
            await read(join(run.env.releasePath(host, R1), 'builder-image.txt')),
            `node:${major}-bookworm`
          )
        }
      }
    )
  }).timeout(60_000)

  test('rebuilds in the same process for the next release', async ({ assert }) => {
    for (const location of ['local', 'container']) {
      await scenario(
        {
          recipe: 'nextjs',
          files: NEXT,
          store: { build: { location } },
          nextRelease: 'next-release',
          tasks: ['nextjs:prepare'],
        },
        (run) => {
          assert.equal(run.exitCode, 0, run.stderr)
          assert.lengthOf(
            run.calls.filter(
              (call) =>
                call.bin === 'npm' && call.args.includes('next') && call.args.includes('build')
            ),
            2
          )
        }
      )
    }
  }).timeout(60_000)

  test('builds the standalone server in a container of the server platform', async ({ assert }) => {
    await scenario(
      {
        recipe: 'nextjs',
        files: NEXT,
        remotes: [{ name: 'web', arch: 'aarch64' }],
        store: { build: { location: 'container' }, nextjs_path: '' },
        tasks: ['nextjs:prepare', 'deploy:release', 'deploy:update_code', 'deploy:install'],
      },
      async (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        const build = builderRun(run)!
        // Native modules are built for the Node.js major of the server.
        assert.include(build.args, 'node:22-bookworm')
        assert.includeMembers(build.args, ['--platform', 'linux/arm64'])
        assert.include(build.args, 'catapult-app-nextjs-npm:/root/.npm')

        const release = run.env.releasePath('web', R1)
        assert.equal(await read(join(release, 'server.js')), 'server')
        assert.equal(await read(join(release, '.next', 'static', 'chunk.js')), 'chunk')
        assert.equal(await read(join(release, 'node_modules', 'native', 'platform.txt')), 'aarch64')
        // Nothing left to install on the server, and the project is untouched.
        assert.lengthOf(remoteNpm(run), 0)
        const project = join(run.env.root, 'project')
        assert.equal(await read(join(project, 'node_modules', 'native', 'platform.txt')), 'darwin')
        assert.isFalse(existsSync(join(project, '.next')))
      }
    )
  }).timeout(60_000)

  test('picks the builder image from the Node.js version of the server', async ({ assert }) => {
    await scenario(
      {
        recipe: 'nextjs',
        files: NEXT,
        store: { build: { location: 'container' }, nextjs_path: '' },
        env: { FAKE_NODE_VERSION: 'v24.11.0' },
        tasks: ['nextjs:prepare'],
      },
      (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        assert.include(builderRun(run)!.args, 'node:24-bookworm')
      }
    )
    await scenario(
      {
        recipe: 'nextjs',
        files: NEXT,
        store: { build: { location: 'container' }, nextjs_path: '' },
        env: { FAKE_NODE_MISSING: '1' },
        tasks: ['nextjs:prepare'],
      },
      (run) => {
        assert.equal(run.exitCode, 1)
        assert.include(run.stderr, 'Node.js was not found on the server')
      }
    )
  }).timeout(60_000)

  test('keeps the server build steps by default', async ({ assert }) => {
    await scenario(
      {
        recipe: 'nextjs',
        files: NEXT,
        store: { nextjs_path: '' },
        tasks: ['nextjs:prepare', 'deploy:release', 'deploy:update_code'],
      },
      async (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        assert.isUndefined(builderRun(run))
        // deploy:update_code delivers the source code, as before.
        const release = run.env.releasePath('web', R1)
        assert.isTrue(existsSync(join(release, 'package.json')))
        assert.isFalse(existsSync(join(release, 'server.js')))
      }
    )
  }).timeout(60_000)
})

test.group('adonisjs — build locations', () => {
  test('uploads files packaged in the AdonisJS build container', async ({ assert }) => {
    await scenario(
      {
        recipe: './container_build_tasks',
        deploy: true,
        files: ADONIS,
        store: { build: { location: 'container' } },
        env: { CONTAINER_BUILD_RECIPE: 'adonisjs' },
      },
      async (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        assert.equal(
          await read(join(run.env.releasePath('web', R1), 'generated.txt')),
          'prepared\n'
        )
      }
    )
  }).timeout(60_000)

  test('builds and installs production dependencies in a container', async ({ assert }) => {
    await scenario(
      {
        recipe: 'adonisjs',
        files: ADONIS,
        remotes: [{ name: 'web', arch: 'aarch64' }],
        store: { build: { location: 'container' } },
        tasks: ['adonisjs:prepare', 'deploy:release', 'deploy:update_code', 'deploy:install'],
      },
      async (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        assert.include(builderRun(run)!.args.at(-1), 'npm ci --omit=dev')
        const release = run.env.releasePath('web', R1)
        assert.equal(await read(join(release, 'bin', 'server.js')), 'server')
        assert.isTrue(existsSync(join(release, 'package.json')))
        assert.equal(await read(join(release, 'node_modules', 'dep', 'platform.txt')), 'aarch64')
        assert.lengthOf(remoteNpm(run), 0)
        const project = join(run.env.root, 'project')
        assert.equal(await read(join(project, 'node_modules', 'dep', 'platform.txt')), 'darwin')
        assert.isFalse(existsSync(join(project, 'build')))
      }
    )
  }).timeout(60_000)

  test('installs production dependencies locally after a local build', async ({ assert }) => {
    await scenario(
      {
        recipe: 'adonisjs',
        files: ADONIS,
        store: { build: { location: 'local' } },
        tasks: ['adonisjs:prepare', 'deploy:release', 'deploy:update_code', 'deploy:install'],
      },
      async (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        assert.isUndefined(builderRun(run))
        const install = run.calls.find((call) => call.bin === 'npm' && call.side === 'local')
        assert.deepEqual(install?.args, ['ci', '--omit=dev'])
        assert.equal(install?.cwd, join(run.env.root, 'project', 'build'))
        // The server only receives the build output with its dependencies.
        const release = run.env.releasePath('web', R1)
        assert.equal(await read(join(release, 'bin', 'server.js')), 'server')
        assert.isTrue(existsSync(join(release, 'node_modules', 'dep', 'platform.txt')))
        assert.lengthOf(remoteNpm(run), 0)
      }
    )
  }).timeout(60_000)

  test('adonisjs_local still installs production dependencies on the server', async ({
    assert,
  }) => {
    await scenario(
      {
        recipe: 'adonisjs_local',
        files: ADONIS,
        tasks: ['deploy:build', 'deploy:release', 'deploy:update_code', 'deploy:install'],
      },
      async (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        assert.isFalse(run.calls.some((call) => call.bin === 'npm' && call.side === 'local'))
        assert.deepEqual(
          remoteNpm(run).map((call) => call.args.join(' ')),
          ['ci --omit=dev']
        )
      }
    )
  }).timeout(60_000)
})

test.group('node — build.env', () => {
  test('passes build.env to the install and build on the server', async ({ assert }) => {
    await scenario(
      {
        recipe: 'adonisjs',
        files: ADONIS,
        store: { build: { env: { BUILD_ENV_PROBE: "it's set" } } },
        tasks: ['deploy:release', 'deploy:update_code', 'deploy:install', 'deploy:build'],
      },
      (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        const install = remoteNpm(run).find((call) => call.args[0] === 'ci')
        assert.equal(install?.buildEnv, "it's set")
        const build = run.calls.find((call) => call.bin === 'node' && call.args[0] === 'ace')
        assert.equal(build?.side.startsWith('remote'), true)
        assert.equal(build?.buildEnv, "it's set")
      }
    )
  }).timeout(60_000)

  test('passes build.env to a local build and install', async ({ assert }) => {
    await scenario(
      {
        recipe: 'adonisjs',
        files: ADONIS,
        store: { build: { location: 'local', env: { BUILD_ENV_PROBE: 'local' } } },
        tasks: ['adonisjs:prepare'],
      },
      (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        const local = run.calls.filter(
          (call) =>
            call.side === 'local' &&
            ['node', 'npm'].includes(call.bin) &&
            call.args[0] !== '--version'
        )
        assert.isAbove(local.length, 1)
        for (const call of local) assert.equal(call.buildEnv, 'local', call.args.join(' '))
      }
    )
  }).timeout(60_000)

  test('passes build.env to the Next.js build on the server', async ({ assert }) => {
    await scenario(
      {
        recipe: 'nextjs',
        files: NEXT,
        store: { nextjs_path: '', build: { env: { BUILD_ENV_PROBE: 'next' } } },
        tasks: ['deploy:release', 'deploy:update_code', 'deploy:install', 'deploy:build'],
      },
      (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        const calls = remoteNpm(run)
        assert.isAbove(calls.length, 1)
        for (const call of calls) assert.equal(call.buildEnv, 'next', call.args.join(' '))
      }
    )
  }).timeout(60_000)
})

test.group('adonisjs — compatibility', () => {
  test('a local build uploads source_path, as adonisjs_local did', async ({ assert }) => {
    await scenario(
      {
        recipe: 'adonisjs',
        files: { ...ADONIS, 'dist/server.js': 'custom output' },
        store: { build: { location: 'local' }, source_path: './dist' },
        tasks: ['adonisjs:prepare', 'deploy:release', 'deploy:update_code'],
      },
      async (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        const release = run.env.releasePath('web', R1)
        assert.equal(await read(join(release, 'server.js')), 'custom output')
      }
    )
  }).timeout(60_000)
})

test.group('node — version requirements', () => {
  test('reads engines.node ranges', ({ assert }) => {
    const cases: [string, string, boolean | null][] = [
      ['24.11.0', '>=24.0.0', true],
      ['22.22.1', '>=24.0.0', false],
      ['22.12.0', '^20.19.0 || >=22.12.0', true],
      ['21.0.0', '^20.19.0 || >=22.12.0', false],
      ['20.20.0', '^20.19.0 || >=22.12.0', true],
      ['20.1.5', '~20.1', true],
      ['20.2.0', '~20.1.0', false],
      ['22.4.1', '22.x', true],
      ['24.0.0', '>= 18 < 23', false],
      ['24.13.0', '<=24', true],
      ['24.13.0', '>24', false],
      ['24.13.0', '22 - 24', true],
      ['24.0.0-rc.1', '>=24', false],
      ['22.0.0', 'lts/*', null],
    ]
    for (const [version, range, expected] of cases) {
      assert.equal(satisfies(version, range), expected, `${version} ${range}`)
    }
  })

  test('refuses a server Node.js older than the framework requires', async ({ assert }) => {
    const lockfile = JSON.stringify({
      packages: { 'node_modules/@adonisjs/core': { engines: { node: '>=24.0.0' } } },
    })
    for (const location of ['remote', 'container']) {
      await scenario(
        {
          recipe: 'adonisjs',
          files: { ...ADONIS, 'package-lock.json': lockfile },
          store: { build: { location } },
          env: { FAKE_NODE_VERSION: 'v22.22.1' },
          tasks: ['adonisjs:prepare'],
        },
        (run) => {
          assert.equal(run.exitCode, 1, location)
          assert.include(
            run.stderr,
            '@adonisjs/core requires Node.js >=24.0.0, the server runs 22.22.1'
          )
          assert.isUndefined(builderRun(run))
        }
      )
    }
  }).timeout(60_000)
})

test.group('node — package managers', () => {
  test('builds install and exec commands for each package manager', ({ assert }) => {
    assert.equal(pmCommands('npm').install, 'npm ci')
    assert.equal(pmCommands('npm').exec('next build'), 'npm exec -- next build')
    assert.equal(pmCommands('pnpm').installProd, 'pnpm install --frozen-lockfile --prod')
    assert.equal(pmCommands('yarn').exec('next build'), 'yarn exec next build')
    assert.equal(pmCommands('bun').exec('next build'), 'bun x next build')
  })
})
