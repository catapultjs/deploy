import { test } from '@japa/runner'
import { mkdtemp, mkdir, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execa } from 'execa'

// ssh receiving the tar stream of the core upload: extracts it into `received`.
async function transfer(store: Record<string, unknown>) {
  const directory = await mkdtemp(join(tmpdir(), 'cata-archive-'))
  try {
    const output = join(directory, 'standalone output')
    await mkdir(output)
    await writeFile(join(output, '.hidden'), 'hidden asset')
    await writeFile(join(output, 'extra.txt'), 'post-build artifact')
    await symlink('extra.txt', join(output, 'link'))
    await writeFile(
      join(directory, 'ssh'),
      `#!${process.execPath}
const received = ${JSON.stringify(join(directory, 'received'))}
require('node:fs').mkdirSync(received, { recursive: true })
const result = require('node:child_process').spawnSync('tar', ['-xzf', '-', '-C', received], { stdio: 'inherit' })
process.exit(result.status ?? 1)
`,
      { mode: 0o755 }
    )
    const result = await execa(
      process.execPath,
      [
        fileURLToPath(new URL('./fixtures/run_nextjs_local.ts', import.meta.url)),
        JSON.stringify({ uploadOnly: true, store: { nextjs_out_path: output, ...store } }),
      ],
      { reject: false, env: { PATH: `${directory}${delimiter}${process.env.PATH}` } }
    )
    const received = join(directory, 'received')
    return {
      result,
      hidden: await readFile(join(received, '.hidden'), 'utf8').catch(() => null),
      link: await readlink(join(received, 'link')).catch(() => null),
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

test.group('Next.js upload', () => {
  test('sends the standalone output as one stream, hidden files and links included', async ({
    assert,
  }) => {
    const value = await transfer({})
    assert.equal(value.result.exitCode, 0, value.result.stderr)
    assert.equal(value.hidden, 'hidden asset')
    assert.equal(value.link, 'extra.txt')
    assert.notInclude(value.result.stdout + value.result.stderr, 'nextjs_upload_archive')
  }).timeout(20_000)

  test('ignores the deprecated nextjs_upload_archive with a warning', async ({ assert }) => {
    const value = await transfer({ nextjs_upload_archive: true })
    assert.equal(value.result.exitCode, 0, value.result.stderr)
    assert.include(
      value.result.stdout + value.result.stderr,
      'nextjs_upload_archive is deprecated and ignored'
    )
    assert.equal(value.hidden, 'hidden asset')
  }).timeout(20_000)
})
