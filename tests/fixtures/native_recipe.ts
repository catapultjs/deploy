/**
 * Test recipe registering a fake "mytool" toolchain on the native foundation.
 */
import '../../recipes/deploy/release.ts'
import '../../recipes/native/index.ts'
import { setToolchain } from '../../recipes/native/config.ts'

setToolchain({
  name: 'mytool',
  binary: 'app',
  files: ['public'],
  image: 'builder/mytool:1',
  check: ['mytool', 'version'],
  crossCompiles: process.env.MYTOOL_CROSS === '1',
  containerCaches: { cache: '/cache' },
  remoteCaches: { MYTOOL_CACHE: 'mytool' },
  build: (target, location, compiler = 'mytool') => ({
    command: `${compiler} build`,
    env: location === 'local' ? { MYTOOL_ARCH: target.arch } : ({} as Record<string, string>),
  }),
})
