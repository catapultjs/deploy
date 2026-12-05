/**
 * TYPE: native
 * DESCRIPTION:
 * Deploys a Laravel Go application: the binary is built on the server, locally
 * (cross-compiled) or in a local container, delivered with the public assets, then
 * migrations run. Add a process manager to restart the application (recipes/systemd).
 */
import { get } from '../index.ts'
import './laravel_native/index.ts'
import { nativeBuild, setToolchain } from './native/config.ts'

/** GOARCH (and GOARM) of an OCI platform. */
export function goArch(platform: string): Record<string, string> {
  const [, arch = '', variant = ''] = platform.split('/')
  if (arch === 'arm') return { GOARCH: 'arm', GOARM: variant.replace('v', '') || '7' }
  return { GOARCH: arch }
}

setToolchain({
  name: 'go',
  get binary() {
    return nativeBuild().binary ?? 'app'
  },
  // Views and migrations are embedded in the binary.
  optionalFiles: ['public', 'bootstrap/ssr'],
  image: 'golang:1.27-bookworm',
  check: ['go', 'version'],
  crossCompiles: true,
  localUsesHostLibc: (env) => env.CGO_ENABLED !== '0',
  containerCaches: { mod: '/go/pkg/mod', build: '/root/.cache/go-build' },
  remoteCaches: { GOMODCACHE: 'go-mod', GOCACHE: 'go-build' },
  build(target, location, compiler = 'go') {
    const config = nativeBuild()
    const command = `${compiler} build -o "$CATAPULT_OUT/${config.binary ?? 'app'}" .`
    if (location !== 'local' && config.static === undefined) return { command }
    // Without cgo, Go cross-compiles for the server from any machine.
    const cgo = config.static === undefined ? get<boolean>('laravel_go_cgo', false) : !config.static
    const cgoEnabled = cgo ? '1' : '0'
    if (
      config.static !== undefined &&
      config.env?.CGO_ENABLED !== undefined &&
      config.env.CGO_ENABLED !== cgoEnabled
    ) {
      throw new Error(`build.static requires CGO_ENABLED=${cgoEnabled} for Laravel Go`)
    }
    return {
      command,
      env: { CGO_ENABLED: cgoEnabled, GOOS: 'linux', ...goArch(target.platform) },
      requireStatic: config.static === true,
    }
  },
})
