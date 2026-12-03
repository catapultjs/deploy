---
description: Complete API reference for @catapultjs/deploy — all exported functions, types and template variables.
outline: deep
---

# API Reference

All functions are exported from `@catapultjs/deploy`.

Enums (`PackageManager`, `Verbose`) are available from a dedicated entry point:

```typescript
import { PackageManager, Verbose } from '@catapultjs/deploy/enums'
```

## Configuration

### `defineConfig(config)`

Initialises the deployment configuration. Must be used as the default export of your `deploy.ts`.

```typescript
export default defineConfig({
  keepReleases: 5,
  hosts: [
    {
      name: 'production',
      ssh: 'deploy@example.com',
      deployPath: '/home/deploy/myapp',
      branch: 'main',
    },
  ],
})
```

**Options**

| Option            | Type             | Description                                                                                                                                                                                |
| ----------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `hosts`           | `Host[]`         | List of servers to deploy to                                                                                                                                                               |
| `keepReleases?`   | `number`         | Newest releases to keep (default: `5`), plus protected `current` and `previous` targets                                                                                                                                                  |
| `repository?`     | `string`         | Git repository URL (auto-detected from origin)                                                                                                                                             |
| `packageManager?` | `PackageManager` | Package manager used by `pm()`, `pmInstall()`, `pmInstallProd()`, `pmExec()` (auto-detected from lock files, defaults to `PackageManager.NPM`)                                                         |
| `hooks?`          | `Hooks`          | Lifecycle hooks (`beforeDeploy`, `afterDeploy`, …)                                                                                                                                         |
| `verbose?`        | `Verbose`        | Verbosity level: `Verbose.SILENT` nothing, `Verbose.NORMAL` shows task progress, `Verbose.TRACE` also prints SSH commands, `Verbose.DEBUG` also streams stdout (default: `Verbose.TRACE`) |

**Host options**

| Option         | Type                         | Description                     |
| -------------- | ---------------------------- | ------------------------------- |
| `name`         | `string`                     | Host identifier                 |
| `ssh`          | `string \| SshConfig`        | SSH connection string or object |
| `deployPath`   | `string`                     | Absolute path on the server     |
| `branch?`      | `string \| BranchWithPrompt` | Branch to deploy                |
| `healthcheck?` | `Healthcheck`                | Healthcheck configuration       |
| `bin?`         | `Record<string, string>`     | Per-host binary path overrides  |
| `multiplexing?` | `boolean`                   | SSH connection multiplexing (`ControlMaster`/`ControlPath`). Auto-detected when unset: enabled on Unix, disabled on Windows (native OpenSSH has no control-socket support). Set explicitly to override |

**SshConfig options**

| Option          | Type     | Description                                                     |
| --------------- | -------- | --------------------------------------------------------------- |
| `user`          | `string` | SSH user                                                        |
| `host`          | `string` | SSH host                                                        |
| `port?`         | `number` | SSH port (default: `22`)                                        |
| `identityFile?` | `string` | Path to the private key file (`ssh -i`); `~` is expanded by ssh. Implies `IdentitiesOnly=yes` — only this key is used, with no fallback to the agent's other identities or default `~/.ssh/id_*` files |

```typescript
ssh: { user: 'deploy', host: 'example.com', port: 2222, identityFile: '~/.ssh/deploy_ed25519' }
```

When `ssh` is a plain string (an alias), configure the key via `~/.ssh/config`
(`IdentityFile`) instead.

On Windows, prefer forward slashes or `~` to avoid backslash escaping in the config
file — `"C:/Users/me/.ssh/deploy_ed25519"` or `"~/.ssh/deploy_ed25519"`. A native
path with backslashes must be escaped (`"C:\\Users\\me\\.ssh\\deploy_ed25519"`).

**BranchWithPrompt options**

| Option | Type      | Description                                                              |
| ------ | --------- | ------------------------------------------------------------------------ |
| `name` | `string`  | Default branch name                                                      |
| `ask`  | `boolean` | Prompt the user to enter a branch name, with `name` as the default value |

```typescript
branch: { name: 'develop', ask: true }
```

**Healthcheck options**

| Option     | Type     | Description                                   |
| ---------- | -------- | --------------------------------------------- |
| `url?`     | `string` | URL to check after deployment                 |
| `retries?` | `number` | Number of attempts before failing             |
| `delayMs?` | `number` | Delay between retries in ms (default: `3000`) |

```typescript
healthcheck: {
  url: 'http://127.0.0.1:3333/health',
  retries: 10,
  delayMs: 3000,
}
```

**bin options**

Map of binary name to absolute path on the server. Used by `bin()` to resolve the correct executable per host.

```typescript
bin: {
  node: '/home/deploy/.nvm/versions/node/v22/bin/node',
  npm: '/home/deploy/.nvm/versions/node/v22/bin/npm',
}
```

---

## Task DSL

These functions are used inside task callbacks to build the SSH command sequence.

### `desc(description)`

Sets a description for the next `task()` call. Used by `cata list:tasks` to display a description column. Optional.

```typescript
import { desc, task, cd, run } from '@catapultjs/deploy'

desc('Builds the application assets')
task('my:build', () => {
  cd('{{release_path}}')
  run('npm run build')
})
```

---

### `task(name, fn)`

Registers a task. If a task with the same name already exists, it is replaced.

```typescript
import { task, cd, run } from '@catapultjs/deploy'

task('my:build', () => {
  cd('{{release_path}}')
  run('npm ci')
  run('npm run build')
})
```

The callback receives a [`TaskContext`](#taskcontext) as its first argument:

```typescript
task('my:build', async ({ host, paths, config, release, logger }) => {
  // ...
})
```

**TaskContext fields**

| Field     | Type     | Description                                        |
| --------- | -------- | -------------------------------------------------- |
| `host`    | `Host`   | The host being deployed to                         |
| `paths`   | `Paths`  | Resolved server paths                              |
| `config`  | `Config` | The resolved deploy configuration                  |
| `release` | `string` | The release name (e.g. `2024-01-15T10-30-00-000Z`) |
| `logger`  | `Logger` | Logger instance for output                         |

**Paths fields**

| Field        | Value                                |
| ------------ | ------------------------------------ |
| `base`       | `{deployPath}`                       |
| `current`    | `{deployPath}/current`               |
| `releases`   | `{deployPath}/releases`              |
| `release`    | `{deployPath}/releases/{release}`    |
| `shared`     | `{deployPath}/shared`                |
| `cataConfig` | `{deployPath}/.catapult`             |
| `repo`       | `{deployPath}/.catapult/repo`        |
| `lock`       | `{deployPath}/.catapult/deploy.lock` |

---

### `cd(path)`

Sets the working directory for subsequent `run()` calls. Supports [template variables](#template-variables).

```typescript
cd('{{release_path}}')
```

Must be called inside a task callback.

---

### `run(command)`

Queues a shell command to run on the server. Supports [template variables](#template-variables).
All queued commands are sent in a single SSH session at the end of the task, prefixed with `set -e`.

```typescript
run('npm ci')
run('npm run build')
```

Must be called inside a task callback.

---

### `bin(name)`

Resolves a binary path. Checks the current host's `bin` config first, then falls back to the binary name.

```typescript
task('my:build', () => {
  cd('{{release_path}}')
  run(`${bin('node')} my-script.js`)
})
```

Per-host binary paths are configured in `defineConfig`:

```typescript
{
  name: 'production',
  ssh: 'deploy@example.com',
  deployPath: '/home/deploy/myapp',
  bin: {
    node: '/home/deploy/.nvm/versions/node/v22/bin/node',
  },
}
```

---

### `local(command, options?)`

Executes a shell command on the local machine. Flushes any queued `run()` commands first.
Prints the command at `Verbose.TRACE` level and streams stdout at `Verbose.DEBUG` level.

| Option | Type                     | Description                                                     |
| ------ | ------------------------ | --------------------------------------------------------------- |
| `cwd?` | `string`                 | Working directory for the command (defaults to `process.cwd()`) |
| `env?` | `Record<string, string>` | Variables added to the environment of the command               |

```typescript
task('my:task', async () => {
  await local('npm run build')
  await local('npm run test', { cwd: './frontend' })
  await upload('./dist/.', '{{release_path}}/dist')
})
```

Must be called inside an `async` task callback.

---

### `container(command, options?)`

Executes a shell command inside the active build container from an async task. Place `deploy:prepare_build` before the task in a [custom container build pipeline](./recipes/nextjs#custom-tasks-in-the-build-container). Pending remote commands are flushed first.

The command starts in the application directory, or at the project root for Laravel builds. Pass `{ cwd: 'path' }` to override it with a relative or absolute path inside the container.

```typescript
task('app:package', async () => {
  await container('node deploy/package-standalone.mjs')
})
```

---

### `upload(localPath, remotePath)`

Uploads a local file or directory to the remote server. Flushes any queued `run()` commands first.
Supports [template variables](#template-variables) in `remotePath`. If `remotePath` is relative, it is resolved against `host.deployPath`.

A file is sent with SCP. A directory is sent as one compressed tar stream over SSH, much faster than `scp -r` for many small files such as `node_modules`, and symbolic links stay links. Destinations follow `scp -r`:

| `localPath` | Result                                                                          |
| ----------- | ------------------------------------------------------------------------------- |
| `dist/.`    | The contents of `dist` go into `remotePath`, created if missing                 |
| `dist`      | `remotePath/dist` when `remotePath` is an existing directory, else `remotePath` |

```typescript
task('my:task', async () => {
  await upload('./dist/app.zip', '{{release_path}}/app.zip')
  await upload('./dist/.', '{{release_path}}')
})
```

Must be called inside an `async` task callback.

---

### `download(remotePath, localPath)`

Downloads a file or directory from the remote server via SCP. Flushes any queued `run()` commands first.
Supports [template variables](#template-variables) in `remotePath`. If `remotePath` is relative, it is resolved against `host.deployPath`.

```typescript
task('my:task', async () => {
  await download('{{release_path}}/config.json', './config.json')
})
```

Must be called inside an `async` task callback.

---

### `isVerbose(level)`

Returns `true` if the current verbosity is at least `level`. Useful for conditional logging inside async tasks.

```typescript
import { task, isVerbose } from '@catapultjs/deploy'
import { Verbose } from '@catapultjs/deploy/enums'

task('my:task', async ({ host, logger }) => {
  if (isVerbose(Verbose.NORMAL)) logger.step(host.name, 'doing something')
  if (isVerbose(Verbose.TRACE)) logger.cmd('my-command --flag')
})
```

---

## Pipeline

### `getPipeline()`

Returns a copy of the current pipeline as an array of task names.

```typescript
const pipeline = getPipeline()
// ['deploy:lock', 'deploy:release', ...]
```

---

### `setPipeline(tasks)`

Replaces the entire pipeline.

```typescript
setPipeline([
  'deploy:release',
  'deploy:update_code',
  'deploy:shared',
  'deploy:publish',
  'deploy:cleanup',
  'deploy:unlock',
])
```

---

### `before(existing, newTask)`

Inserts `newTask` immediately before `existing` in the pipeline. Throws if `existing` is not found.

```typescript
before('deploy:publish', 'my:task')
```

---

### `after(existing, newTask)`

Inserts `newTask` immediately after `existing` in the pipeline. Throws if `existing` is not found.

```typescript
after('deploy:publish', 'my:task')
```

---

### `remove(name)`

Removes a task from the pipeline. Throws if the task is not found.

```typescript
remove('deploy:log_revision')
```

---

### `inPipeline(name)`

Returns `true` if the task is present in the current pipeline.

```typescript
if (inPipeline('deploy:healthcheck')) {
  after('deploy:healthcheck', 'notify')
} else {
  after('deploy:publish', 'notify')
}
```

---

### `onSetup(fn)`

Registers a callback to run during `cata deploy:setup`, after the base directories are created. Useful for creating shared directories or files specific to your application.

```typescript
import { onSetup } from '@catapultjs/deploy'
import { ssh, q, getPaths } from '@catapultjs/deploy/utils'

onSetup(async (ctx, host, logger) => {
  const paths = getPaths(host.deployPath, ctx.release)
  await ssh(host, `mkdir -p ${q(paths.shared + '/uploads')}`)
  logger.step(host.name, 'uploads directory ready')
})
```

---

### `onStatus(fn)`

Registers a callback to run during `cata status`. Useful for reporting additional information such as a process manager version or queue state.

Return an object to add entries to the status report: each key is printed as an aligned `key value` line in text mode, and merged into the host entry of the `status --json` output.

```typescript
import { onStatus } from '@catapultjs/deploy'
import { ssh } from '@catapultjs/deploy/utils'

onStatus(async (_ctx, host) => {
  const { stdout } = await ssh(host, `set +e\nmy-service --version || true`)
  return { 'my-service': stdout.trim() || 'unavailable' }
})
```

The callback still receives a `logger` as third argument for free-form output, but anything logged this way only appears in text mode — it is omitted from `status --json`.

---

### `onBeforeRollback(fn)`

Registers a callback to run before a rollback switches the `current` symlink, for manual (`cata rollback`, `catapult.rollback()`) and automatic rollbacks. `ctx.release` is the target release. Throw to refuse the rollback: nothing has changed on the server yet. Keep the callback read-only.

```typescript
import { onBeforeRollback } from '@catapultjs/deploy'
import { ssh, q, getPaths, isSshConnectionError } from '@catapultjs/deploy/utils'

onBeforeRollback(async (ctx, host) => {
  const paths = getPaths(host.deployPath, ctx.release)
  try {
    await ssh(host, `set -e\n[ -f ${q(paths.release + '/release.json')} ]`)
  } catch (error) {
    if (isSshConnectionError(error)) throw error
    throw new Error(`[${host.name}] release ${ctx.release} has no manifest`)
  }
})
```

---

### `onRollback(fn)`

Registers a callback to run after a rollback switched the `current` symlink, before the healthcheck. `ctx.release` is the restored release. Use it to restart the services of that release. It runs after the built-in PM2 and systemd restarts.

```typescript
import { onRollback } from '@catapultjs/deploy'
import { ssh, q, getPaths } from '@catapultjs/deploy/utils'

onRollback(async (ctx, host, logger) => {
  const paths = getPaths(host.deployPath, ctx.release)
  await ssh(host, `set -e\ncd ${q(paths.release)}\n./bin/restart`)
  logger.step(host.name, `restarted ${ctx.release}`)
})
```

---

## Store

Key/value store for sharing configuration between `deploy.ts` and recipes.

**Core keys**

| Key             | Type       | Default | Used by                         |
| --------------- | ---------- | ------- | ------------------------------- |
| `shared_dirs`   | `string[]` | `[]`    | `deploy:shared`                 |
| `shared_files`  | `string[]` | `[]`    | `deploy:shared`, `deploy:setup` |
| `writable_dirs` | `string[]` | `[]`    | `deploy:setup`                  |

`source_path` is a core transfer option: the core upload sends it with a default of `./.`. Recipes can replace that task or set an artifact directory. The core upload does not honor `.gitignore`.

**Recipe keys**

| Key                      | Type                               | Default             | Used by                          |
| ------------------------ | ---------------------------------- | ------------------- | -------------------------------- |
| `adonisjs_path`          | `string`                           | `''`                | `recipes/adonisjs`               |
| `astro_mode` | `string \| Record<string, string>` | `'production'` | `recipes/astro_static` |
| `directus_path`          | `string`                           | `''`                | `recipes/directus`               |
| `directus_snapshot_path` | `string`                           | `'./snapshot.yaml'` | `recipes/directus`               |
| `nuxt_path`              | `string`                           | `''`                | `recipes/nuxt`                   |
| `redis_db`               | `number \| number[]`               | `1`                 | `recipes/redis`                  |
| `source_path` | `string` | `./.` for the core upload | Core upload, rsync fallback, and recipe-specific artifact/path defaults |
| `rsync_source_path`      | `string`                           | `./`                | `recipes/rsync`                  |
| `rsync_excludes`         | `string[]`                         | `[]`                | `recipes/rsync`                  |
| `systemd_service`        | `string`                           | `'app'`             | `recipes/systemd`                |
| `systemd_use_sudo`       | `boolean`                          | `true`              | `recipes/systemd`                |
| `systemd_logs_lines`     | `number`                           | `100`               | `recipes/systemd`                |
| `vitepress_path`         | `string`                           | `''`                | `recipes/vitepress`              |

Additional options supported by the package:

| Key | Type | Default / behavior | Reference |
| --- | --- | --- | --- |
| `astro_path` | `string` | Initialized from `source_path` or `''` | [Astro](./recipes/astro) |
| `nextjs_path` | `string` | `''` for local builds; remote recipe initializes from `source_path` | [Next.js](./recipes/nextjs), [local](./recipes/nextjs_local) |
| `nextjs_out_path` | `string` | `.next/standalone` (remote recipe uses a trailing slash) | [Next.js local](./recipes/nextjs_local) |
| `nextjs_server_path` | `string` | `server.js`, relative to standalone output | [Next.js local](./recipes/nextjs_local) |
| `systemd_services` | `string[]` | Non-empty list; overrides `systemd_service` | [systemd](./recipes/systemd) |
| `systemd_unit_files` | `string[]` | `[]`; local `.service` files for installation | [systemd](./recipes/systemd) |
| `caddy_config_path` | `string` | `/etc/caddy/Caddyfile` | [Caddy](./recipes/caddy) |
| `caddy_local_config_path` | `string` | `./Caddyfile` | [Caddy](./recipes/caddy) |
| `caddy_upload_path` | `string` | Value of `caddy_config_path` | [Caddy](./recipes/caddy) |
| `caddy_use_sudo` | `boolean` | `true` | [Caddy](./recipes/caddy) |
| `caddy_validate_before_reload` | `boolean` | `true` | [Caddy](./recipes/caddy) |

Some recipes initialize store values at module evaluation time. Set overrides after loading those recipes, or use the JSON loader's store configuration. Read each recipe's path rules before combining `source_path` with a monorepo subdirectory.

### `set(key, value)`

Stores a value under the given key.

```typescript
import { set } from '@catapultjs/deploy'

set('shared_dirs', ['storage', 'logs'])
```

---

### `get(key, defaultValue?)`

Retrieves a value from the store. Returns `defaultValue` if the key is not set.

```typescript
import { get } from '@catapultjs/deploy'

const dirs = get<string[]>('shared_dirs', [])
```

---

### `has(key)`

Returns `true` if the key is set.

```typescript
import { has } from '@catapultjs/deploy'

if (has('source_path')) {
  // ...
}
```

---

## Package manager

### `pm()`

Returns the current package manager binary. Reads `packageManager` from `defineConfig`, defaults to `npm`.

```typescript
run(`${pm()} run build`)
```

---

### `pmInstall()`

Returns the install command with frozen lockfile for the current package manager.

| `packageManager` | Command                          |
| ---------------- | -------------------------------- |
| `npm`            | `npm ci`                         |
| `pnpm`           | `pnpm install --frozen-lockfile` |
| `yarn`           | `yarn install --frozen-lockfile` |
| `bun`            | `bun ci`                         |

```typescript
run(pmInstall())
```

---

### `pmInstallProd()`

Returns the production-only install command for the current package manager.

| `packageManager` | Command                                       |
| ---------------- | --------------------------------------------- |
| `npm`            | `npm ci --omit=dev`                           |
| `pnpm`           | `pnpm install --frozen-lockfile --prod`       |
| `yarn`           | `yarn install --frozen-lockfile --production` |
| `bun`            | `bun ci --omit=dev`                           |

```typescript
run(pmInstallProd())
```

---

### `pmExec(command)`

Returns the command that runs a binary of the project dependencies with the current package manager.

| `packageManager` | Command                 |
| ---------------- | ----------------------- |
| `npm`            | `npm exec -- <command>` |
| `pnpm`           | `pnpm exec <command>`   |
| `yarn`           | `yarn exec <command>`   |
| `bun`            | `bun x <command>`       |

```typescript
run(pmExec('next build'))
```

---

### `pmCommands(manager, binary?)`

Returns the commands of a given package manager: `install`, `installProd` and `exec(command)`, the same as `pmInstall()`, `pmInstallProd()` and `pmExec()`. Unlike them, it does not read the configuration: use it to build a command that runs elsewhere than on the server, for example in a container.

| Parameter | Type             | Description                                                                                              |
| --------- | ---------------- | -------------------------------------------------------------------------------------------------------- |
| `manager` | `PackageManager` | Package manager (`npm`, `pnpm`, `yarn`, `bun`)                                                           |
| `binary?` | `string`         | Binary in the commands, defaults to `manager`. `pmInstall()` and others pass `pm()`, which applies `bin` |

```typescript
const { install, exec } = pmCommands('pnpm')
await local(
  `docker run --rm -v "$PWD:/app" -w /app node:24 sh -c "corepack enable && ${install} && ${exec('vite build')}"`
)
```

---

## Template variables

Available in `cd()` and `run()`:

::: v-pre
| Variable | Value |
| ------------------- | ---------------------------------------------- |
| `{{release_path}}` | `/base/releases/<release>` |
| `{{current_path}}` | `/base/current` |
| `{{shared_path}}` | `/base/shared` |
| `{{releases_path}}` | `/base/releases` |
| `{{base_path}}` | `/base` |
| `{{release}}` | Release name (e.g. `2024-01-15T10-30-00-000Z`) |
:::
