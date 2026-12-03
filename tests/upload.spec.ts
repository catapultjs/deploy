import { test } from '@japa/runner'
import { lstat, mkdir, mkdtemp, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { Host } from '../src/types.ts'
import { TaskRunner } from '../src/task/runner.ts'
import { getPaths } from '../src/utils.ts'

// sshd runs the remote command with a shell, stdin attached; scp copies locally and logs.
const FAKE_SSH = `#!${process.execPath}
const { spawnSync } = require('node:child_process')
const result = spawnSync('sh', ['-c', process.argv.at(-1)], {
  stdio: 'inherit',
  env: { ...process.env, HOME: process.env.UPLOAD_HOME },
})
process.exit(result.status ?? 1)
`
const FAKE_SCP = `#!${process.execPath}
const fs = require('node:fs')
const args = process.argv.slice(2)
fs.appendFileSync(process.env.UPLOAD_HOME + '/scp.log', JSON.stringify(args) + '\\n')
fs.cpSync(args.at(-2), args.at(-1).replace(/^[^:]+:/, ''), { recursive: true })
`

async function withRemote(
  callback: (
    upload: (local: string, remote: string) => Promise<void>,
    root: string
  ) => Promise<void>
) {
  const root = await mkdtemp(join(tmpdir(), 'cata-upload-'))
  const path = process.env.PATH
  try {
    await mkdir(join(root, 'bin'))
    await writeFile(join(root, 'bin/ssh'), FAKE_SSH, { mode: 0o755 })
    await writeFile(join(root, 'bin/scp'), FAKE_SCP, { mode: 0o755 })
    process.env.PATH = `${join(root, 'bin')}${delimiter}${path}`
    process.env.UPLOAD_HOME = root
    await mkdir(join(root, 'local/dist/node_modules/.bin'), { recursive: true })
    await writeFile(join(root, 'local/dist/server.js'), 'server')
    await writeFile(join(root, 'local/dist/node_modules/tool.js'), 'tool')
    await symlink('../tool.js', join(root, 'local/dist/node_modules/.bin/tool'))
    await mkdir(join(root, 'remote/release'), { recursive: true })

    const host: Host = {
      name: 'test',
      ssh: 'deploy@example.test',
      deployPath: join(root, 'remote'),
      multiplexing: false,
    }
    const runner = new TaskRunner()
    runner.set({
      host,
      paths: getPaths(host.deployPath, 'r'),
      config: { hosts: [host] },
      release: 'r',
    } as never)
    await callback((local, remote) => runner.upload(local, remote), root)
  } finally {
    process.env.PATH = path
    delete process.env.UPLOAD_HOME
    await rm(root, { recursive: true, force: true })
  }
}

test.group('upload', () => {
  test('streams the contents of dir/. into the remote directory', async ({ assert }) => {
    await withRemote(async (upload, root) => {
      await upload(`${join(root, 'local/dist')}/.`, 'release')
      const release = join(root, 'remote/release')
      assert.equal(await readFile(join(release, 'server.js'), 'utf8'), 'server')
      // Symbolic links stay links, as in node_modules/.bin.
      const link = join(release, 'node_modules/.bin/tool')
      const stats = await lstat(link)
      assert.isTrue(stats.isSymbolicLink())
      assert.equal(await readlink(link), '../tool.js')
      assert.isFalse(existsSync(join(root, 'scp.log')))
    })
  }).timeout(20_000)

  test('puts dir inside an existing remote directory, or creates it', async ({ assert }) => {
    await withRemote(async (upload, root) => {
      await upload(join(root, 'local/dist'), 'release')
      assert.equal(await readFile(join(root, 'remote/release/dist/server.js'), 'utf8'), 'server')

      await upload(join(root, 'local/dist'), 'fresh')
      assert.equal(await readFile(join(root, 'remote/fresh/server.js'), 'utf8'), 'server')
    })
  }).timeout(20_000)

  test('keeps scp for a single file', async ({ assert }) => {
    await withRemote(async (upload, root) => {
      await upload(join(root, 'local/dist/server.js'), 'release/server.js')
      assert.equal(await readFile(join(root, 'remote/release/server.js'), 'utf8'), 'server')
      assert.include(await readFile(join(root, 'scp.log'), 'utf8'), 'server.js')
    })
  }).timeout(20_000)
})
