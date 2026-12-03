/**
 * Native foundation shared by the compiled-language recipes (laravel_go, laravel_rust):
 * builds a binary for the platform of the servers and delivers it to the release.
 * Internal: imported by those recipes, not a public API yet.
 */
import type {} from '../../src/types.ts'
import { execa } from 'execa'
import { type TaskContext, task, desc } from '../../index.ts'
import { Verbose } from '../../src/enums.ts'
import { ssh } from '../../src/utils.ts'
import { localEngine } from '../oci/engine.ts'
import { nativeBuild, toolchain } from './config.ts'
import { type LocalBuild, assertLocalBuild, buildOnce, buildRemote } from './build.ts'
import { targetOf } from './target.ts'
import { upload } from './upload.ts'

declare module '../../src/types.ts' {
  interface TaskRegistry {
    'native:check': true
    'native:build': true
    'native:upload': true
  }
}

function verbosity(config: TaskContext['config']): number {
  return config.verbose ?? Verbose.SILENT
}

const built = new Map<string, Promise<LocalBuild>>()

desc('Checks the native build configuration and the platform of the server')
task('native:check', async ({ host, config, logger }: TaskContext) => {
  const tool = toolchain()
  const { location, engine } = nativeBuild()
  const target = await targetOf(host)
  if (location === 'remote') {
    const result = await ssh(host, `${tool.check} >/dev/null 2>&1 && echo yes || echo no`)
    if (result.stdout.trim() !== 'yes') {
      throw new Error(
        `[${host.name}] ${tool.name} is not installed on the server (\`${tool.check}\` failed)`
      )
    }
  } else if (location === 'local') {
    // Before the assets and the build: fail fast when the binary could not run.
    assertLocalBuild(tool, host, target)
    const result = await execa('sh', ['-c', tool.check], { reject: false })
    if (result.exitCode !== 0)
      throw new Error(`${tool.name} is not installed on this machine (\`${tool.check}\` failed)`)
  } else {
    await localEngine(engine ?? 'docker', engine)
  }
  const rsync = await execa('rsync', ['--version'], { reject: false })
  if (location !== 'remote' && rsync.exitCode !== 0) {
    throw new Error('rsync is required on this machine to deliver the binary')
  }
  if (verbosity(config) >= Verbose.NORMAL) {
    const libc = target.glibc ? `glibc ${target.glibc}` : target.libc
    logger.step(host.name, `${target.platform}, ${libc}, ${location} build`)
  }
})

desc('Builds the binary for the platform of the server')
task('native:build', async ({ host, config, logger, release, paths }: TaskContext) => {
  const { location } = nativeBuild()
  const request = { host, target: await targetOf(host), logger, verbose: verbosity(config) }
  if (location === 'remote') {
    await buildRemote(request, paths)
    return
  }
  built.set(`${host.name}|${release}`, buildOnce(location, request))
  await built.get(`${host.name}|${release}`)
})

desc('Uploads the locally built binary and its files to the release')
task('native:upload', async ({ host, config, logger, release, paths }: TaskContext) => {
  if (nativeBuild().location === 'remote') return
  const pending = built.get(`${host.name}|${release}`)
  if (!pending) throw new Error('native:build must run before native:upload')
  await upload(
    host,
    await pending,
    toolchain().files ?? [],
    paths.release,
    logger,
    verbosity(config)
  )
})
