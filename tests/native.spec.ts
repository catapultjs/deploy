import { test } from '@japa/runner'
import { existsSync } from 'node:fs'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { compareVersions, elfPlatform, parseLibc } from '../recipes/native/target.ts'
import { type Run, R1, scenario } from './helpers/oci_harness.ts'

const RECIPE = './native_recipe'
const TASKS = ['native:check', 'deploy:release', 'native:build', 'native:upload']
const FILES = { 'public/index.html': '<h1>ok</h1>' }

const builds = (run: Run) =>
  run.calls.filter(
    (call) => call.bin === 'mytool' && call.args[0] === 'build'
  ) as (Run['calls'][number] & {
    out?: string
    cache?: string
    arch?: string
  })[]

async function delivered(run: Run, host = 'web') {
  const release = run.env.releasePath(host, R1)
  const header = await readFile(join(release, 'app'))
  const info = await stat(join(release, 'app'))
  return {
    platform: elfPlatform(header),
    executable: Boolean(info.mode & 0o100),
    public: existsSync(join(release, 'public', 'index.html')),
  }
}

test.group('native — builds', () => {
  test('uses the host compiler and package manager overrides for Laravel remote builds', async ({
    assert,
  }) => {
    for (const [recipe, compiler, version] of [
      ['laravel_go', 'go', 'version'],
      ['laravel_rust', 'cargo', '--version'],
    ]) {
      await scenario(
        {
          recipe,
          deploy: true,
          remotes: [
            {
              name: 'web',
              bin: {
                [compiler]: '$ROOT/custom tools/compiler',
                npm: '$ROOT/custom tools/npm',
              },
            },
          ],
          files: {
            ...FILES,
            'Cargo.toml': '[package]\nname = "demo"\n',
            'package.json': '{"scripts":{"build":"vp build"}}',
            'package-lock.json': '{}',
          },
          async setup(env) {
            const shared = join(env.deployPath('web'), 'shared')
            const tools = join(env.root, 'custom tools')
            await mkdir(shared, { recursive: true })
            await mkdir(tools)
            await writeFile(join(shared, '.env'), 'APP_ENV=production\nAPP_KEY=key\n')
            for (const [name, command] of [
              ['compiler', compiler],
              ['npm', 'npm'],
            ]) {
              await writeFile(
                join(tools, name),
                [
                  '#!/bin/sh',
                  `printf '%s\\n' "${name} $1" >> "$(dirname "$0")/calls"`,
                  `exec ${command} "$@"`,
                  '',
                ].join('\n'),
                { mode: 0o755 }
              )
            }
          },
        },
        async (run) => {
          assert.equal(run.exitCode, 0, run.stderr)
          assert.equal(
            await readFile(join(run.env.root, 'custom tools', 'calls'), 'utf8'),
            `compiler ${version}\nnpm ci\nnpm run\ncompiler build\n`
          )
        }
      )
    }
  }).timeout(60_000)

  test('builds in a container for the platform of the server, once for all hosts', async ({
    assert,
  }) => {
    await scenario(
      {
        recipe: RECIPE,
        tasks: TASKS,
        files: FILES,
        remotes: [{ name: 'web1' }, { name: 'web2' }],
        store: { build: { location: 'container' } },
      },
      async (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        // The first run probes the libc of the image, the second one builds.
        const build = run.calls.find(
          (call) => call.args[0] === 'run' && !call.args.at(-1)?.includes('ldd')
        )!
        assert.includeMembers(build.args, ['--rm', '--platform', 'linux/amd64', '-w', '/src'])
        assert.include(build.args, 'catapult-app-mytool-cache:/cache')
        assert.include(build.args, 'builder/mytool:1')
        assert.lengthOf(builds(run), 1)
        for (const host of ['web1', 'web2']) {
          assert.deepEqual(await delivered(run, host), {
            platform: 'linux/amd64',
            executable: true,
            public: true,
          })
        }
      }
    )
  }).timeout(60_000)

  test('builds locally when the toolchain cross-compiles', async ({ assert }) => {
    await scenario(
      {
        recipe: RECIPE,
        tasks: TASKS,
        files: FILES,
        remotes: [{ name: 'web', arch: 'aarch64' }],
        store: { build: { location: 'local' } },
        env: { MYTOOL_CROSS: '1' },
      },
      async (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        const [build] = builds(run)
        assert.equal(build.side, 'local')
        assert.equal(build.arch, 'aarch64')
        assert.match(build.out ?? '', /\.catapult\/build\/linux-arm64$/)
        const binary = await delivered(run)
        assert.equal(binary.platform, 'linux/arm64')
      }
    )
  }).timeout(60_000)

  test('builds on the server with caches kept in shared/', async ({ assert }) => {
    await scenario(
      { recipe: RECIPE, tasks: TASKS, store: { build: { location: 'remote' } } },
      async (run) => {
        assert.equal(run.exitCode, 0, run.stderr)
        const [build] = builds(run)
        const release = run.env.releasePath('web', R1)
        assert.equal(build.side, 'remote-deploy@web')
        assert.equal(build.cwd, release)
        assert.equal(build.out, release)
        assert.equal(build.cache, join(run.env.deployPath('web'), 'shared', '.cache', 'mytool'))
        assert.isFalse(run.calls.some((call) => call.bin === 'rsync'))
      }
    )
  }).timeout(60_000)
})

test.group('native — checks', () => {
  test('refuses what would not run on the server', async ({ assert }) => {
    const cases: [Parameters<typeof scenario>[0], string][] = [
      [
        {
          store: { build: { location: 'local' } },
          remotes: [{ name: 'web', arch: 'riscv64' }],
        },
        'mytool cannot build linux/riscv64 binaries on this machine',
      ],
      [
        {
          store: { build: { location: 'container' } },
          env: {
            FAKE_IMAGE_LDD: 'ldd (Debian GLIBC 2.41-12) 2.41',
            FAKE_LDD: 'ldd (Debian GLIBC 2.36-9) 2.36',
          },
        },
        'builder/mytool:1 uses glibc 2.41 but the server has 2.36',
      ],
      [
        {
          store: { build: { location: 'container' } },
          env: { FAKE_LDD: 'musl libc (x86_64)' },
        },
        'the server uses musl libc',
      ],
      [
        { store: { build: { location: 'container' } }, env: { MYTOOL_WRONG: '1' } },
        'is a linux/arm64 binary but the server runs linux/amd64',
      ],
      [
        { store: { build: { location: 'container' } }, env: { MYTOOL_FAIL: '1' } },
        'error: cannot find package',
      ],
      [
        { store: { build: { location: 'remote' } }, env: { MYTOOL_MISSING: '1' } },
        'mytool is not installed on the server',
      ],
      [{ store: { build: { location: 'cloud' } } }, 'build.location must be one of'],
    ]
    for (const [options, message] of cases) {
      await scenario({ recipe: RECIPE, tasks: TASKS, files: FILES, ...options }, (run) => {
        assert.equal(run.exitCode, 1, message)
        assert.include(run.stderr, message)
      })
    }
  }).timeout(120_000)

  test('reads the libc of the servers and the platform of binaries', ({ assert }) => {
    assert.deepEqual(parseLibc('ldd (Debian GLIBC 2.36-9+deb12u7) 2.36'), {
      libc: 'gnu',
      glibc: '2.36',
    })
    assert.deepEqual(parseLibc('ldd (GNU libc) 2.42'), { libc: 'gnu', glibc: '2.42' })
    assert.deepEqual(parseLibc('musl libc (x86_64)'), { libc: 'musl', glibc: null })
    assert.deepEqual(parseLibc(''), { libc: 'unknown', glibc: null })
    assert.isBelow(compareVersions('2.31', '2.36'), 0)
    assert.isAbove(compareVersions('2.41', '2.9'), 0)
    const elf = Buffer.alloc(20)
    elf.writeUInt32BE(0x7f454c46, 0)
    elf[5] = 1
    elf.writeUInt16LE(0xb7, 18)
    assert.equal(elfPlatform(elf), 'linux/arm64')
    assert.isNull(elfPlatform(Buffer.from('\xcf\xfa\xed\xfe macho header....', 'latin1')))
  })
})
