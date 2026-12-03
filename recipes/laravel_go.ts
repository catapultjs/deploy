/**
 * TYPE: native
 * DESCRIPTION:
 * Deploys a Laravel Go application: the binary is built on the server, locally
 * (cross-compiled) or in a local container, delivered with the public assets, then
 * migrations run. Add a process manager to restart the application (recipes/systemd).
 */
import { get } from '../index.ts'
import { deliveredFiles } from './laravel_native/index.ts'
import { setToolchain } from './native/config.ts'

/** GOARCH (and GOARM) of an OCI platform. */
export function goArch(platform: string): Record<string, string> {
  const [, arch = '', variant = ''] = platform.split('/')
  if (arch === 'arm') return { GOARCH: 'arm', GOARM: variant.replace('v', '') || '7' }
  return { GOARCH: arch }
}

setToolchain({
  name: 'go',
  binary: 'app',
  // Views and migrations are embedded in the binary.
  get files() {
    return deliveredFiles(['public'])
  },
  image: 'golang:1.27-bookworm',
  check: 'go version',
  crossCompiles: true,
  containerCaches: { mod: '/go/pkg/mod', build: '/root/.cache/go-build' },
  remoteCaches: { GOMODCACHE: 'go-mod', GOCACHE: 'go-build' },
  build(target, location) {
    const command = 'go build -o "$CATAPULT_OUT/app" .'
    if (location !== 'local') return { command }
    // Without cgo, Go cross-compiles for the server from any machine.
    const cgo = get<boolean>('laravel_go_cgo', false)
    return {
      command,
      env: { CGO_ENABLED: cgo ? '1' : '0', GOOS: 'linux', ...goArch(target.platform) },
    }
  },
})
