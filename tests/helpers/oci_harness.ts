/**
 * Test harness for the container recipes: runs tasks in a separate process against
 * fake servers. `ssh` runs remote commands locally with the PATH and architecture of
 * the targeted server, `docker`/`podman` are emulated (images, containers, compose)
 * and the PATH only exposes symlinked system tools, so real engines never interfere.
 */
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execa } from 'execa'

export const R1 = '2026-11-25T10-00-00-000Z'
export const R2 = '2026-11-25T11-00-00-000Z'

const FIXTURE = fileURLToPath(new URL('../fixtures/run_oci.ts', import.meta.url))
const TOOLS = [
  'bash',
  'sh',
  'base64',
  'gzip',
  'zstd',
  'cat',
  'cp',
  'head',
  'dd',
  'tail',
  'df',
  'awk',
  'id',
  'ls',
  'mv',
  'rm',
  'tr',
  'mkdir',
  'git',
  'env',
  'wc',
  'sort',
  'sed',
  'grep',
  'basename',
  'dirname',
  'readlink',
  'ln',
  'touch',
  'mktemp',
  'tee',
  'tar',
  'find',
  'cmp',
  'chmod',
]

// State is kept per side ("local" or "remote-<ssh target>") in OCI_STATE; every call
// is logged to OCI_LOG. Container statuses come from OCI_CONTAINER_STATUS, keyed by
// "service@release" or "service": "state|status" values separated by ";" are
// returned on successive polls.
const ENGINE = `#!${process.execPath}
const fs = require('node:fs')
const path = require('node:path')
const name = path.basename(process.argv[1])
const side = process.env.OCI_SIDE || 'local'
// Docker global option used for registry logins: --config <dir> <command> ...
const argv = process.argv.slice(2)
const configDir = argv[0] === '--config' ? argv[1] : null
const [cmd, ...rest] = configDir ? argv.slice(2) : argv
const file = path.join(process.env.OCI_STATE, side + '.json')
const state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
state.images = state.images || {}
state.containers = state.containers || {}
const save = () => fs.writeFileSync(file, JSON.stringify(state))
// Images pushed to the fake registry, by repository@digest, shared by every side.
const registryFile = path.join(process.env.OCI_STATE, 'registry.json')
const readRegistry = () => (fs.existsSync(registryFile) ? JSON.parse(fs.readFileSync(registryFile, 'utf8')) : {})
const entry = { side, bin: name, args: [cmd, ...rest], cwd: process.cwd(), ...(configDir ? { config: configDir } : {}) }
let sub = ''
let subArgs = []
if (cmd === 'compose') {
  const compose = { project: '', files: [], profiles: [] }
  let i = 0
  while (i < rest.length && ['-p', '-f', '--profile'].includes(rest[i])) {
    if (rest[i] === '-p') compose.project = rest[i + 1]
    if (rest[i] === '-f') compose.files.push(rest[i + 1])
    if (rest[i] === '--profile') compose.profiles.push(rest[i + 1])
    i += 2
  }
  sub = rest[i]
  subArgs = rest.slice(i + 1)
  entry.compose = compose
  entry.args = ['compose', sub, ...subArgs]
}
fs.appendFileSync(process.env.OCI_LOG, JSON.stringify(entry) + '\\n')
const fail = (message) => { process.stderr.write(message + '\\n'); process.exit(1) }
const key = cmd === 'compose' ? 'compose-' + sub : cmd === 'run' && rest.includes('--rm') ? 'run-rm' : cmd
if ((process.env.OCI_FAIL || '').split(',').includes(side + ':' + key)) {
  // One-off commands (migrations) often report their error on stdout, after progress lines.
  if (key === 'compose-run' || key === 'run-rm') {
    process.stderr.write(' Container app-web-run-1a2b Created\\n')
    process.stdout.write('error: column already exists\\n')
  }
  fail(key + ' failed')
}
const config = JSON.parse(process.env.OCI_COMPOSE_CONFIG || '{"services":{}}')
const statuses = JSON.parse(process.env.OCI_CONTAINER_STATUS || '{}')

if (cmd === 'compose') {
  // Like podman compose, whatever the provider: the banner mentions podman-compose(1).
  if (name === 'podman') process.stderr.write('\u001b[4m>>>> Executing external compose provider "/usr/bin/provider". Please see podman-compose(1) for how to disable this message. <<<<\\n\u001b[0m')
  switch (sub) {
    case 'version':
      if (process.env.OCI_COMPOSE_MISSING) fail('no compose provider')
      console.log(process.env.OCI_COMPOSE_VERSION || 'Docker Compose version v2.29.0')
      break
    case 'config':
      if (subArgs.includes('--services')) console.log(Object.keys(config.services).join('\\n'))
      else if (subArgs.includes('--format')) console.log(JSON.stringify(config))
      else console.log('name: ' + entry.compose.project)
      break
    case 'up': {
      const targets = subArgs.filter((arg) => !arg.startsWith('-'))
      for (const service of targets.length ? targets : Object.keys(config.services)) {
        state.containers[entry.compose.project + '-' + service + '-1'] = {
          labels: { 'com.docker.compose.project': entry.compose.project, 'com.docker.compose.service': service },
          release: path.basename(process.cwd()),
          polls: 0,
        }
      }
      save()
      break
    }
    case 'logs': console.log('web-1  | listening'); break
    case 'ps': console.log('NAME   STATUS'); break
  }
  process.exit(0)
}

switch (cmd) {
  case '--version': console.log(process.env.OCI_VERSION || name + ' version 9.9.9'); break
  case 'info': console.log(process.env.OCI_STATE); break
  case 'build': {
    const ref = rest[rest.indexOf('-t') + 1]
    state.images[ref] = process.env.OCI_BUILD_ID || 'sha256:built'
    state.labels = state.labels || {}
    state.labels[ref] = rest[rest.indexOf('--label') + 1]
    save()
    break
  }
  case 'image': {
    const ref = rest.at(-1)
    if (!state.images[ref]) fail('no such image ' + ref)
    const format = rest[rest.indexOf('--format') + 1] || ''
    const config = process.env.OCI_IMAGE_CONFIG || '{"Cmd":["node"]}'
    if (format.includes('RepoDigests')) console.log(JSON.stringify((state.repoDigests || {})[ref] || []))
    else if (format.includes('RootFS')) console.log(JSON.stringify([process.env.OCI_BUILD_CONTENT || 'layer-' + state.images[ref]]) + '\\n' + config)
    else if (format.includes('Healthcheck')) console.log(side !== 'local' && process.env.OCI_DROP_HEALTHCHECK ? 'null' : JSON.stringify(JSON.parse(config).Healthcheck || null))
    else console.log(state.images[ref])
    break
  }
  case 'save': { const ref = rest.at(-1); if (!state.images[ref]) fail('no such image'); process.stdout.write('ARCHIVE ' + ref + ' ' + state.images[ref] + '\\n' + 'x'.repeat(64 * 1024)); break }
  case 'load': { const data = fs.readFileSync(0, 'utf8'); const m = data.match(/^ARCHIVE (\\S+) (\\S+)\\n/); if (!m) fail('invalid archive'); state.images[m[1]] = m[2]; save(); console.log('Loaded image: ' + m[1]); break }
  case 'tag': if (!state.images[rest[0]]) fail('no such image'); state.images[rest[1]] = state.images[rest[0]]; save(); break
  case 'push': {
    if (process.env.OCI_PUSH_FAIL) fail('denied: requested access to the resource is denied')
    const ref = rest.at(-1)
    if (!state.images[ref]) fail('no such image ' + ref)
    const repository = ref.slice(0, ref.lastIndexOf(':'))
    const digest = 'sha256:' + require('node:crypto').createHash('sha256').update(ref).digest('hex')
    const registry = readRegistry()
    registry[repository + '@' + digest] = state.images[ref]
    fs.writeFileSync(registryFile, JSON.stringify(registry))
    state.repoDigests = state.repoDigests || {}
    state.repoDigests[ref] = [repository + '@' + digest]
    save()
    console.log(ref.slice(ref.lastIndexOf(':') + 1) + ': digest: ' + digest + ' size: 1234')
    break
  }
  case 'login': {
    const password = fs.readFileSync(0, 'utf8')
    if (process.env.OCI_REGISTRY_PASSWORD && password !== process.env.OCI_REGISTRY_PASSWORD) fail('unauthorized: incorrect username or password')
    const authfile = configDir ? path.join(configDir, 'config.json') : rest[rest.indexOf('--authfile') + 1]
    fs.writeFileSync(authfile, JSON.stringify({ auths: { [rest.at(-1)]: {} } }))
    break
  }
  case 'pull': {
    const ref = rest.at(-1)
    if (!ref.includes('@sha256:')) { state.images[ref] = 'sha256:pulled'; save(); break }
    const authfile = configDir ? path.join(configDir, 'config.json') : rest.includes('--authfile') ? rest[rest.indexOf('--authfile') + 1] : null
    if (process.env.OCI_REGISTRY_PASSWORD && !(authfile && fs.existsSync(authfile))) fail('unauthorized: authentication required')
    const id = readRegistry()[ref]
    if (!id) fail('manifest unknown: ' + ref)
    state.images[ref] = id
    save()
    break
  }
  case 'rmi': if ((process.env.OCI_IN_USE || '').split(',').includes(rest[0])) fail('image is in use'); delete state.images[rest[0]]; save(); break
  case 'images': {
    const label = rest.includes('--filter') ? rest[rest.indexOf('--filter') + 1].replace(/^label=/, '') : ''
    for (const ref of Object.keys(state.images)) {
      if (!ref.startsWith(rest.at(-1) + ':')) continue
      if (label && (state.labels || {})[ref] !== label) continue
      console.log(ref)
    }
    break
  }
  case 'ps': {
    const filters = []
    for (let i = 0; i < rest.length; i++) if (rest[i] === '--filter') filters.push(rest[i + 1].replace(/^label=/, ''))
    for (const [container, c] of Object.entries(state.containers)) {
      if (!filters.every((filter) => { const [k, v] = filter.split('='); return c.labels[k] === v })) continue
      const service = c.labels['com.docker.compose.service'] || c.labels['com.catapultjs.service']
      const spec = (statuses[service + '@' + c.release] || statuses[service] || 'running|Up 1 second').split(';')
      const [st, status] = spec[Math.min(c.polls, spec.length - 1)].split('|')
      c.polls++
      console.log(rest.join(' ').includes('.State') ? container + '\\t' + st + '\\t' + status : container)
    }
    save()
    break
  }
  case 'run': {
    const opts = { labels: {}, envFiles: [] }
    const valued = ['--name', '--network', '--restart', '--label', '--user', '--entrypoint', '--env-file', '-p', '-v', '--memory', '--cpus', '--health-cmd', '--health-interval', '--health-timeout', '--health-retries', '--health-start-period', '--platform', '-w', '-e']
    let i = 0
    while (i < rest.length && rest[i].startsWith('-')) {
      if (!valued.includes(rest[i])) { opts[rest[i]] = true; i++; continue }
      const value = rest[i + 1]
      if (rest[i] === '--label') opts.labels[value.slice(0, value.indexOf('='))] = value.slice(value.indexOf('=') + 1)
      else if (rest[i] === '--env-file') opts.envFiles.push(value)
      else opts[rest[i]] = value
      i += 2
    }
    // Builder images run their command on this machine: /src is the mounted project.
    if (rest[i].startsWith('builder/') || rest[i].startsWith('node:')) {
      const command = rest[rest.length - 1]
      if (command.includes('ldd --version')) {
        fs.writeSync(1, (process.env.FAKE_IMAGE_LDD || 'ldd (Debian GLIBC 2.36-9) 2.36') + '\\n')
        break
      }
      const mounts = []
      for (let j = 0; j < rest.length; j++) if (rest[j] === '-v') mounts.push(rest[j + 1])
      const root = mounts.map((mount) => mount.split(':')).find(([, target]) => target === '/src')[0]
      const env = { ...process.env, FAKE_BUILDER_IMAGE: rest[i], FAKE_ARCH: { 'linux/amd64': 'x86_64', 'linux/arm64': 'aarch64' }[opts['--platform']] || 'x86_64' }
      // Named volumes become directories of the state; /src is the project.
      // /work (the copy of the Node.js builds) never touches the real filesystem root.
      const paths = [['/work', path.join(process.env.OCI_STATE, 'work')], ['/src', root]]
      for (const [source, target] of mounts.map((mount) => mount.split(':'))) {
        if (!source.includes('/')) paths.push([target, path.join(process.env.OCI_STATE, 'volumes', source)])
      }
      const local = (value) => paths.reduce((text, [from, to]) => text.replaceAll(from, to), value)
      for (let j = 0; j < rest.length; j++) if (rest[j] === '-e') { const [k, ...v] = rest[j + 1].split('='); env[k] = local(v.join('=')) }
      if (opts['--detach']) {
        state.containers[opts['--name']] = { paths, root, env: Object.fromEntries(Object.entries(env).filter(([key, value]) => process.env[key] !== value)) }
        save()
        break
      }
      const result = require('node:child_process').spawnSync('bash', ['-c', local(command)], { cwd: root, env, stdio: 'inherit' })
      process.exit(result.status ?? 1)
    }
    if (!state.images[rest[i]]) fail('no such image ' + rest[i])
    for (const envFile of opts.envFiles) if (!fs.existsSync(envFile)) fail('env file not found ' + envFile)
    if (opts['--rm']) break
    if (state.containers[opts['--name']]) fail('name already in use ' + opts['--name'])
    state.containers[opts['--name']] = { labels: opts.labels, release: opts.labels['com.catapultjs.release'] || '', polls: 0 }
    save()
    break
  }
  case 'exec': {
    const workdir = rest[0] === '-w' ? rest[1] : '/src'
    const offset = rest[0] === '-w' ? 2 : 0
    const builder = state.containers[rest[offset]]
    if (!builder?.paths) fail('no such builder')
    const local = (value) => builder.paths.reduce((text, [from, to]) => text.replaceAll(from, to), value)
    const [program, ...args] = rest.slice(offset + 1)
    const result = require('node:child_process').spawnSync(program, args.map(local), {
      cwd: local(workdir), env: { ...process.env, ...builder.env }, stdio: 'inherit'
    })
    process.exit(result.status ?? 1)
  }
  case 'network': {
    state.networks = state.networks || {}
    if (rest[0] === 'inspect' && !state.networks[rest.at(-1)]) fail('no such network')
    if (rest[0] === 'create') { state.networks[rest.at(-1)] = true; save() }
    break
  }
  case 'stop': case 'start': case 'restart': if (!state.containers[rest.at(-1)]) fail('no such container ' + rest.at(-1)); break
  case 'rm': if (!state.containers[rest.at(-1)]) fail('no such container'); delete state.containers[rest.at(-1)]; save(); break
  case 'logs': console.log('log line'); break
  case 'container': {
    const restarting = (process.env.OCI_RESTARTING || '').split(',')
    for (const name of rest.slice(3)) {
      const c = state.containers[name]
      if (!c) fail('no such container ' + name)
      const service = c.labels['com.docker.compose.service'] || c.labels['com.catapultjs.service']
      console.log(restarting.includes(service) ? c.polls + ' t' + c.polls : '0 t0')
    }
    break
  }
  default: fail('unknown command ' + cmd)
}
`

const SSH = `#!${process.execPath}
const { spawnSync } = require('node:child_process')
const target = process.argv.at(-2)
const remote = JSON.parse(process.env.OCI_REMOTES)[target]
const command = Buffer.from(process.argv.at(-1).match(/echo ([A-Za-z0-9+/=]+)\\|/)[1], 'base64').toString()
const result = spawnSync('bash', ['-c', command], {
  stdio: 'inherit',
  env: { ...process.env, OCI_SIDE: 'remote-' + target, FAKE_ARCH: remote.arch, PATH: remote.path, FAKE_NODE_VERSION: remote.nodeVersion ?? process.env.FAKE_NODE_VERSION },
})
process.exit(result.status ?? 1)
`

// rsync: logs its arguments and copies the source directory (excludes are not applied).
const RSYNC = `#!${process.execPath}
const fs = require('node:fs')
const args = process.argv.slice(2)
if (args[0] === '--version') { console.log('rsync  version 3.4.1'); process.exit(0) }
fs.appendFileSync(process.env.OCI_LOG, JSON.stringify({ side: process.env.OCI_SIDE || 'local', bin: 'rsync', args, cwd: process.cwd() }) + '\\n')
const dest = args.at(-1).replace(/^[^:]+:/, '')
if (args.includes('--relative')) {
  // Each ./path keeps its relative path under the destination.
  for (const source of args.filter((arg) => arg.startsWith('./'))) {
    fs.cpSync(source, require('node:path').join(dest, source), { recursive: true })
  }
} else {
  fs.cpSync(args.at(-2), dest, { recursive: true })
}
`

// Caddy: validates and reloads; FAKE_CADDY_INVALID makes the configuration invalid.
const CADDY = `#!${process.execPath}
const fs = require('node:fs')
const args = process.argv.slice(2)
fs.appendFileSync(process.env.OCI_LOG, JSON.stringify({ side: process.env.OCI_SIDE || 'local', bin: 'caddy', args, cwd: process.cwd() }) + '\\n')
if (args[0] === 'validate' && process.env.FAKE_CADDY_INVALID) { process.stderr.write('Error: adapting config: unknown directive\\n'); process.exit(1) }
`

// curl: fails for URLs containing FAKE_CURL_FAIL.
const CURL = `#!${process.execPath}
const fs = require('node:fs')
const args = process.argv.slice(2)
const url = args.find((arg) => arg.startsWith('http'))
fs.appendFileSync(process.env.OCI_LOG, JSON.stringify({ side: process.env.OCI_SIDE || 'local', bin: 'curl', args: [url], cwd: process.cwd() }) + '\\n')
if (process.env.FAKE_CURL_FAIL && url.includes(process.env.FAKE_CURL_FAIL)) { process.stderr.write('curl: (22) The requested URL returned error: 503\\n'); process.exit(22) }
`

// Fake compiler of the native recipe tests: writes an ELF header for MYTOOL_ARCH, else
// for the architecture it runs on (FAKE_ARCH). MYTOOL_WRONG writes an arm64 binary.
const MYTOOL = `#!${process.execPath}
const fs = require('node:fs')
const [cmd] = process.argv.slice(2)
fs.appendFileSync(process.env.OCI_LOG, JSON.stringify({ side: process.env.OCI_SIDE || 'local', bin: 'mytool', args: [cmd], cwd: process.cwd(), out: process.env.CATAPULT_OUT, cache: process.env.MYTOOL_CACHE, arch: process.env.MYTOOL_ARCH }) + '\\n')
if (cmd === 'version') process.exit(process.env.MYTOOL_MISSING ? 127 : 0)
if (process.env.MYTOOL_FAIL) { fs.writeSync(2, 'error: cannot find package\\n'); process.exit(1) }
const arch = process.env.MYTOOL_WRONG ? 'aarch64' : process.env.MYTOOL_ARCH || process.env.FAKE_ARCH || 'x86_64'
const header = Buffer.alloc(64)
header.writeUInt32BE(0x7f454c46, 0)
header[4] = 2
header[5] = 1
header.writeUInt16LE(arch === 'aarch64' ? 0xb7 : 0x3e, 18)
fs.mkdirSync(process.env.CATAPULT_OUT, { recursive: true })
fs.writeFileSync(process.env.CATAPULT_OUT + '/app', header, { mode: 0o755 })
`

// Fake Go toolchain. Locally (or in a builder image) it writes an ELF header for
// GOARCH, else for the architecture it runs on; on a server it writes a script that
// logs how the application binary is called (migrations).
const GO = `#!${process.execPath}
const fs = require('node:fs')
const args = process.argv.slice(2)
const side = process.env.OCI_SIDE || 'local'
const env = { GOOS: process.env.GOOS, GOARCH: process.env.GOARCH, CGO_ENABLED: process.env.CGO_ENABLED, GOCACHE: process.env.GOCACHE, GOFLAGS: process.env.GOFLAGS }
fs.appendFileSync(process.env.OCI_LOG, JSON.stringify({ side, bin: 'go', args, cwd: process.cwd(), env }) + '\\n')
if (args[0] === 'version') process.exit(0)
const out = args[args.indexOf('-o') + 1]
fs.mkdirSync(require('node:path').dirname(out), { recursive: true })
if (side.startsWith('remote') && !process.env.FAKE_NATIVE_ELF) {
  fs.writeFileSync(out, '#!/bin/sh\\nprintf \\'{"side":"%s","bin":"app","args":["%s"],"cwd":"%s"}\\\\n\\' "$OCI_SIDE" "$*" "$PWD" >> "$OCI_LOG"\\n', { mode: 0o755 })
} else {
  const arch = { amd64: 'x86_64', arm64: 'aarch64' }[process.env.GOARCH] || process.env.FAKE_ARCH || 'x86_64'
  const header = Buffer.alloc(64 + 56)
  header.writeUInt32BE(0x7f454c46, 0)
  header[4] = 2
  header[5] = 1
  header.writeUInt16LE(arch === 'aarch64' ? 0xb7 : 0x3e, 18)
  header.writeUInt16LE(2, 16)
  header.writeBigUInt64LE(1n, 24)
  header.writeBigUInt64LE(64n, 32)
  header.writeUInt16LE(56, 54)
  header.writeUInt16LE(1, 56)
  header.writeUInt32LE(1, 68)
  header.writeBigUInt64LE(BigInt(header.length), 96)
  header.writeUInt32LE(process.env.FAKE_GO_DYNAMIC ? 3 : 1, 64)
  fs.writeFileSync(out, header, { mode: 0o755 })
}
`

// Fake Cargo: "build" writes an ELF header locally or in a builder image, and a
// logging script on a server. An explicit target adds the target directory level.
const CARGO = `#!${process.execPath}
const fs = require('node:fs')
const path = require('node:path')
const args = process.argv.slice(2)
const side = process.env.OCI_SIDE || 'local'
fs.appendFileSync(process.env.OCI_LOG, JSON.stringify({ side, bin: 'cargo', args, cwd: process.cwd(), env: { CARGO_TARGET_DIR: process.env.CARGO_TARGET_DIR, CARGO_BUILD_JOBS: process.env.CARGO_BUILD_JOBS } }) + '\\n')
if (args[0] === '--version') process.exit(0)
const name = /name\\s*=\\s*"([^"]+)"/.exec(fs.readFileSync('Cargo.toml', 'utf8'))[1]
const target = args.includes('--target') ? args[args.indexOf('--target') + 1] : ''
const targetDir = args.includes('--target-dir') ? args[args.indexOf('--target-dir') + 1] : process.env.CARGO_TARGET_DIR || 'target'
const out = path.join(targetDir, target, 'release', name)
fs.mkdirSync(path.dirname(out), { recursive: true })
if (side.startsWith('remote') && !process.env.FAKE_NATIVE_ELF) {
  fs.writeFileSync(out, '#!/bin/sh\\nprintf \\'{"side":"%s","bin":"app","args":["%s"],"cwd":"%s"}\\\\n\\' "$OCI_SIDE" "$*" "$PWD" >> "$OCI_LOG"\\n', { mode: 0o755 })
} else {
  const header = Buffer.alloc(64 + 56)
  header.writeUInt32BE(0x7f454c46, 0)
  header[4] = 2
  header[5] = 1
  header.writeUInt16LE(2, 16)
  const arch = target ? target.split('-')[0] : process.env.FAKE_ARCH
  header.writeUInt16LE(arch === 'aarch64' ? 0xb7 : 0x3e, 18)
  header.writeBigUInt64LE(1n, 24)
  header.writeBigUInt64LE(64n, 32)
  header.writeUInt16LE(56, 54)
  header.writeUInt16LE(1, 56)
  header.writeUInt32LE(1, 68)
  header.writeBigUInt64LE(BigInt(header.length), 96)
  header.writeUInt32LE(process.env.FAKE_CARGO_DYNAMIC ? 3 : 1, 64)
  fs.writeFileSync(out, header, { mode: 0o755 })
}
`

// Fake npm: "run build" writes public/build/manifest.json.
const NPM = `#!${process.execPath}
const fs = require('node:fs')
const args = process.argv.slice(2)
fs.appendFileSync(process.env.OCI_LOG, JSON.stringify({ side: process.env.OCI_SIDE || 'local', bin: 'npm', args, cwd: process.cwd(), buildEnv: process.env.BUILD_ENV_PROBE }) + '\\n')
if (process.env.FAKE_NPM_FAIL && args[0] === 'run') { fs.writeSync(2, 'vite: build failed\\n'); process.exit(1) }
if (args[0] === 'run' && args[1] === 'build') {
  fs.mkdirSync('public/build', { recursive: true })
  fs.writeFileSync('public/build/manifest.json', '{}')
}
if (process.env.FAKE_STATIC_SITE && args[0] === 'exec') {
  const command = args.slice(2).join(' ')
  const output = command.startsWith('astro build') ? 'dist'
    : command === 'next build' ? 'out'
    : command === 'nuxt generate' ? '.output/public'
    : null
  if (output) {
    fs.mkdirSync(output, { recursive: true })
    fs.writeFileSync(output + '/index.html', '<h1>static</h1>')
    process.exit(0)
  }
}
// next build: a standalone server with a native module built for this platform.
if (args.includes('next') && args.includes('build')) {
  const platform = process.env.FAKE_ARCH || 'host'
  fs.mkdirSync('.next/standalone/node_modules/native', { recursive: true })
  fs.mkdirSync('.next/standalone/.next', { recursive: true })
  fs.writeFileSync('.next/standalone/server.js', 'server')
  fs.writeFileSync('.next/standalone/node_modules/native/platform.txt', platform)
  fs.writeFileSync('.next/standalone/builder-image.txt', process.env.FAKE_BUILDER_IMAGE || 'host')
  fs.mkdirSync('.next/static', { recursive: true })
  fs.writeFileSync('.next/static/chunk.js', 'chunk')
}
// Production install: a dependency built for this platform.
if (args[0] === 'ci' && args.includes('--omit=dev')) {
  fs.mkdirSync('node_modules/dep', { recursive: true })
  fs.writeFileSync('node_modules/dep/platform.txt', process.env.FAKE_ARCH || 'host')
}
`

// Fake node: --version (FAKE_NODE_VERSION) and "ace build"; anything else runs Node.js.
const NODE = `#!${process.execPath}
const fs = require('node:fs')
const args = process.argv.slice(2)
fs.appendFileSync(process.env.OCI_LOG, JSON.stringify({ side: process.env.OCI_SIDE || 'local', bin: 'node', args, cwd: process.cwd(), buildEnv: process.env.BUILD_ENV_PROBE }) + '\\n')
if (args[0] === '--version') { if (process.env.FAKE_NODE_MISSING) process.exit(127); fs.writeSync(1, (process.env.FAKE_NODE_VERSION || 'v22.4.1') + '\\n'); process.exit(0) }
if (args[0] === 'ace' && args[1] === 'build') {
  fs.mkdirSync('build/bin', { recursive: true })
  fs.writeFileSync('build/bin/server.js', 'server')
  process.exit(0)
}
const result = require('node:child_process').spawnSync(process.execPath, args, { stdio: 'inherit' })
process.exit(result.status ?? 1)
`

const SCP = `#!${process.execPath}
const args = process.argv.slice(2)
require('node:fs').cpSync(args.at(-2), args.at(-1).replace(/^[^:]+:/, ''), { recursive: true })
`

// systemd for the Quadlet recipe: starting a unit creates the container described by
// the installed .container file (labels, image) in the engine state. Unit states come
// from FAKE_UNITS, keyed by "base@release" or "base": "ActiveState|SubState|NRestarts"
// values separated by ";" are returned on successive polls.
const SYSTEMCTL = `#!${process.execPath}
const fs = require('node:fs')
const path = require('node:path')
const argv = process.argv.slice(2)
const side = process.env.OCI_SIDE || 'local'
fs.appendFileSync(process.env.OCI_LOG, JSON.stringify({ side, bin: 'systemctl', args: argv, cwd: process.cwd() }) + '\\n')
const all = argv.join(' ')
if (/is-active.*podman\\.socket/.test(all)) { const v = process.env.FAKE_SOCKET || 'active'; console.log(v); process.exit(v === 'active' ? 0 : 3) }
if (/is-enabled.*podman-restart/.test(all)) { const v = process.env.FAKE_RESTART || 'enabled'; console.log(v); process.exit(v === 'enabled' ? 0 : 1) }
const user = argv[0] === '--user'
const [cmd, ...rest] = user ? argv.slice(1) : argv
const engineFile = path.join(process.env.OCI_STATE, side + '.json')
const unitsFile = path.join(process.env.OCI_STATE, 'systemd-' + side + '.json')
const engine = fs.existsSync(engineFile) ? JSON.parse(fs.readFileSync(engineFile, 'utf8')) : {}
engine.images = engine.images || {}
engine.containers = engine.containers || {}
const polls = fs.existsSync(unitsFile) ? JSON.parse(fs.readFileSync(unitsFile, 'utf8')) : {}
const dir = user ? path.join(process.env.XDG_CONFIG_HOME || path.join(process.env.HOME, '.config'), 'containers', 'systemd') : '/etc/containers/systemd'
const find = (current, name) => {
  if (!fs.existsSync(current)) return null
  for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
    const full = path.join(current, entry.name)
    if (entry.isDirectory()) { const found = find(full, name); if (found) return found }
    else if (entry.name === name) return full
  }
  return null
}
const units = rest.filter((arg) => arg.endsWith('.service'))
const describe = (unit) => {
  const base = unit.replace(/\\.service$/, '')
  const file = find(dir, base + '.container')
  const labels = {}
  let image = ''
  for (const line of file ? fs.readFileSync(file, 'utf8').split('\\n') : []) {
    let m = /^Label=([^=]+)=(.*)$/.exec(line)
    if (m) labels[m[1]] = m[2]
    m = /^Image=(.*)$/.exec(line)
    if (m) image = m[1]
  }
  return { base, file, labels, release: image.split(':').pop() }
}
const saveEngine = () => fs.writeFileSync(engineFile, JSON.stringify(engine))
switch (cmd) {
  case 'show-environment': process.exit(process.env.FAKE_MANAGER === 'no' ? 1 : 0)
  case 'daemon-reload': case 'reset-failed': break
  case 'start': case 'restart':
    for (const unit of units) {
      const { base, file, labels, release } = describe(unit)
      if ((process.env.FAKE_UNIT_FAIL || '').split(',').includes(base)) {
        process.stderr.write('Job for ' + unit + ' failed because the control process exited with error code.\\n')
        process.exit(1)
      }
      if (!file || (cmd === 'start' && engine.containers['systemd-' + base])) continue
      engine.containers['systemd-' + base] = { labels, release, polls: 0 }
    }
    saveEngine()
    break
  case 'stop':
    for (const unit of units) delete engine.containers['systemd-' + unit.replace(/\\.service$/, '')]
    saveEngine()
    break
  case 'show': {
    const statuses = JSON.parse(process.env.FAKE_UNITS || '{}')
    const blocks = units.map((unit) => {
      const { base, release } = describe(unit)
      const key = base + '@' + release
      const sequence = (statuses[key] || statuses[base] || 'active|running|0').split(';')
      const count = polls[key] || 0
      polls[key] = count + 1
      const [active, sub, restarts] = sequence[Math.min(count, sequence.length - 1)].split('|')
      return 'Id=' + unit + '\\nActiveState=' + active + '\\nSubState=' + sub + '\\nNRestarts=' + restarts
    })
    fs.writeFileSync(unitsFile, JSON.stringify(polls))
    console.log(blocks.join('\\n\\n'))
    break
  }
  case 'is-active':
    process.exit(process.env.FAKE_UNIT_INACTIVE ? 3 : 0)
  case 'status': console.log(units.map((unit) => '● ' + unit).join('\\n')); break
  default: process.exit(1)
}
`

// Quadlet generator: logs the unit directory it validates (as cwd), fails on demand.
const QUADLET = `#!${process.execPath}
const fs = require('node:fs')
fs.appendFileSync(process.env.OCI_LOG, JSON.stringify({ side: process.env.OCI_SIDE || 'local', bin: 'quadlet', args: process.argv.slice(2), cwd: process.env.QUADLET_UNIT_DIRS || '' }) + '\\n')
if (process.env.FAKE_QUADLET_ERROR) {
  process.stderr.write('quadlet-generator[1]: Loading source unit file x\\nquadlet-generator[1]: ' + process.env.FAKE_QUADLET_ERROR + '\\n')
  process.exit(1)
}
`

export interface Remote {
  name: string
  /** Host executable overrides. $ROOT expands to the scenario directory. */
  bin?: Record<string, string>
  engines?: string[]
  arch?: string
  nodeVersion?: string
  images?: Record<string, string>
  /** `false` when rsync is not installed on the server. */
  rsync?: boolean
  /** Networks existing on the server. */
  networks?: string[]
  /** Existing containers by name: Compose labels of the "app" project unless labels are given. */
  containers?: Record<
    string,
    { service: string; release?: string; labels?: Record<string, string> }
  >
}

export interface OciEnv {
  root: string
  deployPath: (host: string) => string
  releasePath: (host: string, release: string) => string
  /** Rootless Quadlet directory of the fake servers (they share XDG_CONFIG_HOME). */
  quadletDir: string
  /** TMPDIR of the fake servers: temporary files must not be left there. */
  tmpDir: string
}

export interface Scenario {
  recipe?: string
  deploy?: boolean
  store?: Record<string, unknown>
  release?: string
  nextRelease?: string
  remotes?: Remote[]
  localEngines?: string[]
  localImages?: Record<string, string>
  /** Local images built by another project (different project label). */
  otherProjectImages?: string[]
  /** Refs recorded in the server registry (.catapult/images) of each host before running. */
  registry?: string[]
  /** Images already in the fake container registry, by repository@digest. */
  registryImages?: Record<string, string>
  tasks?: string[]
  remove?: string[]
  rollback?: { host: string; target: string }
  env?: Record<string, string>
  compose?: Record<string, unknown>
  statuses?: Record<string, string>
  files?: Record<string, string>
  git?: 'clean' | 'dirty'
  setup?: (env: OciEnv) => Promise<void>
}

export interface Call {
  side: string
  bin: string
  args: string[]
  cwd: string
  /** BUILD_ENV_PROBE seen by the fake npm and node, to check build.env. */
  buildEnv?: string
  compose?: { project: string; files: string[]; profiles: string[] }
}

async function linkTools(directory: string) {
  await mkdir(directory)
  for (const tool of TOOLS) {
    const { stdout, exitCode } = await execa('which', [tool], { reject: false })
    if (exitCode === 0 && stdout.trim()) await symlink(stdout.trim(), join(directory, tool))
  }
}

async function binDir(directory: string, engines: string[]) {
  await mkdir(directory, { recursive: true })
  for (const engine of engines) await writeFile(join(directory, engine), ENGINE, { mode: 0o755 })
}

async function runOci(options: Scenario) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'cata-oci-')))
  const projectDir = join(root, 'project')
  const state = join(root, 'state')
  const log = join(root, 'calls.jsonl')
  const tools = join(root, 'tools')
  const shared = join(root, 'shared-bin')
  const configHome = join(root, '.config')
  const remotes = options.remotes ?? [{ name: 'web' }]
  const env: OciEnv = {
    root,
    deployPath: (host) => join(root, 'srv', host),
    releasePath: (host, release) => join(root, 'srv', host, 'releases', release),
    quadletDir: join(configHome, 'containers', 'systemd'),
    tmpDir: join(root, 'tmp'),
  }

  try {
    await mkdir(projectDir)
    await mkdir(state)
    await mkdir(env.tmpDir)
    if (options.registryImages) {
      await writeFile(join(state, 'registry.json'), JSON.stringify(options.registryImages))
    }
    await writeFile(log, '')
    await linkTools(tools)
    await binDir(shared, [])
    const scripts: Record<string, string> = {
      ssh: SSH,
      scp: SCP,
      systemctl: SYSTEMCTL,
      uname: '#!/bin/sh\necho "${FAKE_ARCH:-x86_64}"\n',
      loginctl: '#!/bin/sh\necho "${FAKE_LINGER:-yes}"\n',
      quadlet: QUADLET,
      caddy: CADDY,
      curl: CURL,
      sudo: '#!/bin/sh\nexec "$@"\n',
      journalctl: '#!/bin/sh\necho "journal: $*"\n',
      stat: '#!/bin/sh\necho "${FAKE_CGROUP:-cgroup2fs}"\n',
      ldd: '#!/bin/sh\nif [ -z "$OCI_SIDE" ] && [ -n "$FAKE_LOCAL_LDD" ]; then\n  echo "$FAKE_LOCAL_LDD"\nelse\n  echo "${FAKE_LDD:-ldd (Debian GLIBC 2.36-9) 2.36}"\nfi\n',
      mytool: MYTOOL,
      go: GO,
      cargo: CARGO,
      npm: NPM,
      node: NODE,
    }
    for (const [name, script] of Object.entries(scripts)) {
      await writeFile(join(shared, name), script, { mode: 0o755 })
    }
    await binDir(join(root, 'local-bin'), options.localEngines ?? ['podman'])
    await writeFile(join(root, 'local-bin', 'rsync'), RSYNC, { mode: 0o755 })
    await writeFile(join(projectDir, 'Containerfile'), 'FROM scratch\n')
    for (const [file, content] of Object.entries(options.files ?? {})) {
      await mkdir(dirname(join(projectDir, file)), { recursive: true })
      await writeFile(join(projectDir, file), content)
    }
    if (options.git) {
      const git = (args: string[]) => execa('git', args, { cwd: projectDir })
      await git(['init', '-q'])
      await git(['-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '.'])
      await git(['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init'])
      if (options.git === 'dirty') await writeFile(join(projectDir, 'dirty.txt'), 'x')
    }
    if (options.localImages) {
      // Local images carry the project label of the "app" project unless listed in otherProjectImages.
      const labels = Object.fromEntries(
        Object.keys(options.localImages).map((ref) => [
          ref,
          options.otherProjectImages?.includes(ref)
            ? 'com.catapultjs.project=other'
            : 'com.catapultjs.project=app',
        ])
      )
      await writeFile(
        join(state, 'local.json'),
        JSON.stringify({ images: options.localImages, labels })
      )
    }

    const remoteEnv: Record<string, { arch: string; path: string; nodeVersion?: string }> = {}
    for (const remote of remotes) {
      const target = `deploy@${remote.name}`
      const bin = join(root, `remote-bin-${remote.name}`)
      await binDir(bin, remote.engines ?? ['podman'])
      if (remote.rsync !== false) await writeFile(join(bin, 'rsync'), RSYNC, { mode: 0o755 })
      remoteEnv[target] = {
        arch: remote.arch ?? 'x86_64',
        nodeVersion: remote.nodeVersion,
        path: [bin, shared, tools].join(delimiter),
      }
      await mkdir(join(env.deployPath(remote.name), 'releases'), { recursive: true })
      await mkdir(join(env.deployPath(remote.name), '.catapult'), { recursive: true })
      if (options.registry) {
        await writeFile(
          join(env.deployPath(remote.name), '.catapult', 'images'),
          options.registry.map((ref) => `${ref}\n`).join('')
        )
      }
      if (remote.images || remote.containers || remote.networks) {
        const containers = Object.fromEntries(
          Object.entries(remote.containers ?? {}).map(([name, container]) => [
            name,
            {
              labels: container.labels ?? {
                'com.docker.compose.project': 'app',
                'com.docker.compose.service': container.service,
              },
              release: container.release ?? 'old',
              polls: 0,
            },
          ])
        )
        await writeFile(
          join(state, `remote-${target}.json`),
          JSON.stringify({
            images: remote.images ?? {},
            containers,
            networks: Object.fromEntries((remote.networks ?? []).map((name) => [name, true])),
          })
        )
      }
    }
    await options.setup?.(env)

    const input = {
      recipe: options.recipe,
      deploy: options.deploy,
      // "$ROOT" in store values stands for the scenario directory.
      store: JSON.parse(
        JSON.stringify({ container_project: 'app', ...options.store }).replaceAll('$ROOT', root)
      ),
      release: options.release ?? R1,
      nextRelease: options.nextRelease,
      hosts: remotes.map((remote) => ({
        name: remote.name,
        ssh: `deploy@${remote.name}`,
        deployPath: env.deployPath(remote.name),
        bin:
          remote.bin &&
          Object.fromEntries(
            Object.entries(remote.bin).map(([name, path]) => [name, path.replaceAll('$ROOT', root)])
          ),
      })),
      tasks:
        options.tasks ??
        (options.deploy ? [] : ['oci:check', 'oci:build', 'deploy:release', 'oci:transfer']),
      rollback: options.rollback,
      remove: options.remove,
    }
    const result = await execa(process.execPath, [FIXTURE, JSON.stringify(input)], {
      cwd: projectDir,
      reject: false,
      env: {
        PATH: [join(root, 'local-bin'), shared, tools].join(delimiter),
        HOME: root,
        XDG_CONFIG_HOME: configHome,
        TMPDIR: env.tmpDir,
        OCI_STATE: state,
        OCI_LOG: log,
        OCI_REMOTES: JSON.stringify(remoteEnv),
        OCI_COMPOSE_CONFIG: JSON.stringify(options.compose ?? { services: {} }),
        OCI_CONTAINER_STATUS: JSON.stringify(options.statuses ?? {}),
        FAKE_ARCH: process.arch === 'arm64' ? 'aarch64' : 'x86_64',
        ...options.env,
      },
    })

    const logContent = await readFile(log, 'utf8')
    const calls = logContent
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Call)
    const images = async (side: string): Promise<Record<string, string>> => {
      const file = join(state, `${side === 'local' ? 'local' : `remote-deploy@${side}`}.json`)
      if (!existsSync(file)) return {}
      const content = await readFile(file, 'utf8')
      return JSON.parse(content).images
    }
    const manifestPath = (host: string, release = input.release) =>
      join(env.releasePath(host, release), 'release.json')
    const manifest = async (host = remotes[0].name, release = input.release) => {
      const file = manifestPath(host, release)
      if (!existsSync(file)) return null
      const content = await readFile(file, 'utf8')
      return JSON.parse(content)
    }
    return { ...result, calls, images, manifest, manifestPath, env }
  } catch (error) {
    await rm(root, { recursive: true, force: true })
    throw error
  }
}

export type Run = Awaited<ReturnType<typeof runOci>>

export async function scenario(options: Scenario, check: (run: Run) => Promise<void> | void) {
  const run = await runOci(options)
  try {
    await check(run)
  } finally {
    await rm(run.env.root, { recursive: true, force: true })
  }
}

/** Engine calls for a side ("local" or "remote-deploy@<host>") and a command. */
export const calls = (run: Run, side: string, command: string) =>
  run.calls.filter((call) => call.side === side && call.args[0] === command)

/** Compose subcommand calls on a host. */
export const composeCalls = (run: Run, host: string, subcommand?: string) =>
  run.calls.filter(
    (call) =>
      call.side === `remote-deploy@${host}` &&
      call.args[0] === 'compose' &&
      (!subcommand || call.args[1] === subcommand)
  )
