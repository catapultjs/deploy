# Official Catapult recipes

Recipes are imported as side effects and register tasks into the pipeline automatically. Import order matters: `set()` calls that configure a recipe must appear **before** the recipe import.

Full docs: https://catapultjs.com/guide/recipes

## Choosing a recipe

| Recipe | Delivers `deploy:update_code`? | Use when |
| --- | --- | --- |
| `recipes/git` | Yes | Server can reach the repo; build runs on the server |
| `recipes/rsync` | Yes | Local build, push artifacts via rsync |
| `recipes/astro` | No (pair with `git` or `rsync`) | Astro, build on the server |
| `recipes/astro_static` | Uses the core upload; `rsync` optional | Deprecated: use `astro` with a local static build |
| `recipes/vitepress` | Yes | VitePress site, build locally, upload dist |
| `recipes/adonisjs_local` | Yes | Deprecated: `adonisjs` with `build.location: local` |
| `recipes/adonisjs` | `remote`: no (pair with `git` or `rsync`); `local`/`container`: yes | AdonisJS, built on the server, locally or in a container (`build.location`) |
| `recipes/nestjs` | No (pair with `git` or `rsync`) | NestJS, build on the server |
| `recipes/nextjs` | `remote`: no (pair with `git` or `rsync`); `local`/`container`: yes | Next.js, built on the server, or standalone built locally or in a container (`build.location`) |
| `recipes/nextjs_local` | Yes | Deprecated: `nextjs` with `build.location: local` |
| `recipes/nextjs_static` | Uses the core upload; `rsync` optional | Deprecated: use `nextjs` with a local static build |
| `recipes/nuxt` | No (pair with `git` or `rsync`) | Nuxt, build on the server |
| `recipes/nuxt_static` | Uses the core upload; `rsync` optional | Deprecated: use `nuxt` with a local static build |
| `recipes/directus` | No (pair with `git` or `rsync`) | Directus, migrations and schema snapshots |
| `recipes/caddy` | No | Caddy validation, reload, and config upload |
| `recipes/pm2` | No | Process management (add to any stack) |
| `recipes/redis` | No | Redis cache flush (add to any stack) |
| `recipes/systemd` | No | systemd service management (add when the host uses systemd) |
| `recipes/tanstack` | No (pair with `git` or `rsync`) | TanStack Start, build on the server |
| `recipes/compose` | Not used (own pipeline) | Compose stack on Docker or Podman, image built locally and streamed over SSH |
| `recipes/container` | Not used (own pipeline) | A few containers from one image on Docker or Podman, without Compose |
| `recipes/quadlet` | Not used (own pipeline) | systemd services with Podman Quadlet, image built locally and streamed over SSH |
| `recipes/laravel_go` | Not used (own pipeline) | Laravel Go binary, built on the server, cross-compiled locally or in a container |
| `recipes/laravel_rust` | Not used (own pipeline) | Laravel Rust binary, built on the server or in a container |

---

## `recipes/git`

```typescript
import '@catapultjs/deploy/recipes/git'
```

Requires `branch` on each host. `repository` is auto-detected from `git remote get-url origin`.

| Task | Inserted | Description |
| --- | --- | --- |
| `git:check` | after `deploy:lock` | Verifies the branch exists on the remote |
| `git:update` | before `deploy:update_code` | Clones a bare mirror into `.catapult/repo`, or fetches it |
| `deploy:update_code` | — | Clones or resets the branch from the local mirror into the release |

No store keys.

---

## `recipes/rsync`

```typescript
import '@catapultjs/deploy/recipes/rsync'
```

Always uses `--delete`. Trailing slash on the source is added automatically.

| Task | Inserted | Description |
| --- | --- | --- |
| `deploy:update_code` | — | Syncs a local directory into `releases/<release>/` via rsync |

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `rsync_source_path` | `string` | `./` | Local source directory |
| `source_path` | `string` | — | Fallback if `rsync_source_path` is not set |
| `rsync_excludes` | `string[]` | `[]` | Patterns passed to `--exclude` |

```typescript
set('rsync_source_path', './dist')
set('rsync_excludes', ['.env'])
import '@catapultjs/deploy/recipes/rsync'
```

---

## `recipes/astro`

```typescript
import '@catapultjs/deploy/recipes/astro'
```

For a static site, use `build: { location: 'local', static: true }`. The build runs before the deployment lock and Catapult uploads the generated artifact. Remove the Git transfer recipe for static exports. See [Static site exports](https://catapultjs.com/guide/build#static-site-exports).

Remote build. Does not override `deploy:update_code` — pair with `git` or `rsync`.

| Task | Inserted | Description |
| --- | --- | --- |
| `deploy:install` | after `deploy:update_code` | Installs dependencies in the release |
| `deploy:build` | after `deploy:shared` | Runs `astro build` on the server |

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `astro_path` | `string` | `''` | Sub-path to the Astro app (monorepo) |
| `source_path` | `string` | `''` | Used as default for `astro_path` |

```typescript
set('astro_path', 'apps/web')
import '@catapultjs/deploy/recipes/astro'
```

Enable standalone server output in `astro.config.mjs`:

```typescript
import { defineConfig } from 'astro/config'
import node from '@astrojs/node'

export default defineConfig({
  output: 'server',
  adapter: node({
    mode: 'standalone',
  }),
})
```

---

## `recipes/astro_static`

Deprecated. Use `recipes/astro` with `build: { location: 'local', static: true }`. Existing configs still work. See the [static site export guide](https://catapultjs.com/guide/build#static-site-exports).

```typescript
import '@catapultjs/deploy/recipes/astro_static'
```

Local build for static Astro sites. Sets `source_path` to `./dist/.` and runs `astro build --mode <astro_mode>` before the remote lock step.

Uses the built-in `deploy:update_code` task by default, which transfers `source_path` over SSH (tar stream for directories). Import `rsync` only if rsync-based transfers are preferred. Do not combine with `git`.

| Task | Inserted | Description |
| --- | --- | --- |
| `deploy:build` | before `deploy:lock` | Runs `astro build --mode <astro_mode>` locally |

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `astro_mode` | `string \| Record<string, string>` | `'production'` | Build mode. String = same for all hosts; object = per host name |
| `source_path` | `string` | `'./dist/.'` | Local static output directory to transfer |

```typescript
// Per-host modes
set('astro_mode', { production: 'production', staging: 'staging' })
import '@catapultjs/deploy/recipes/astro_static'
```

Optional rsync transfer:

```typescript
import '@catapultjs/deploy/recipes/astro_static'
import '@catapultjs/deploy/recipes/rsync'
```

---

## `recipes/vitepress`

```typescript
import '@catapultjs/deploy/recipes/vitepress'
```

| Task | Inserted | Description |
| --- | --- | --- |
| `deploy:build` | before `deploy:lock` | Runs `vitepress build <vitepress_path>` locally |
| `deploy:update_code` | — | Uploads `<vitepress_path>.vitepress/dist` to `releases/<release>` |

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `vitepress_path` | `string` | `''` | Path passed to `vitepress build`; output read from `<path>.vitepress/dist` |
| `source_path` | `string` | `''` | Used as default for `vitepress_path` |

```typescript
set('vitepress_path', 'docs/')
import '@catapultjs/deploy/recipes/vitepress'
```

---

## `recipes/adonisjs`

```typescript
import '@catapultjs/deploy/recipes/adonisjs'
```

`build.location`: `remote` (default) builds on the server and does not override `deploy:update_code` — pair with `git` or `rsync`; AdonisJS 7 needs Node.js 24+ on the server; `remote` also needs an official Node.js build (Debian/Ubuntu packages lack the type stripping `node ace` uses). `adonisjs:prepare` / `nextjs:prepare` check the server Node.js against `engines.node` of the project and of `@adonisjs/core` / `next` (from the lockfile) in every location. `local` builds before `deploy:lock`, installs production deps in `build/` locally (native modules match this machine: fine on a Linux x64 CI runner for x64 servers, use `container` from macOS) and uploads `source_path` (`<adonisjs_path>/build/.` by default); no package manager on the server. `container` builds and installs production deps in `node:<server major>-bookworm` for the server platform (native modules match, no package manager on the server); project `node_modules`/`build` untouched; `build.image`, `build.engine` apply. `build.env` reaches install and build in every location (exported on the server with `remote`), e.g. `NODE_OPTIONS: '--max-old-space-size=1024'` (a build needing more then fails instead of exhausting the server). With `local`/`container`, no transfer recipe.

| Task | Inserted | Description |
| --- | --- | --- |
| `deploy:install` | after `deploy:update_code` | Installs dependencies in the release |
| `deploy:build` | after `deploy:shared` | Runs `node ace build`, copies `package.json` + lockfile into `build/`, creates `build/tmp` |
| `ace:migration:run` | before `deploy:publish` | Runs `node ace migration:run --force` |
| `ace:migration:rollback` | manual | Runs `node ace migration:rollback` |
| `ace:migration:status` | manual | Runs `node ace migration:status` |
| `ace:list:routes` | manual | Runs `node ace list:routes` |

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `writable_dirs` | `string[]` | `['storage', 'logs', 'tmp']` | Created in `shared/` at setup |
| `shared_dirs` | `string[]` | `['storage', 'logs']` | Symlinked into each release |
| `shared_files` | `string[]` | `['.env']` | Symlinked into each release |
| `adonisjs_path` | `string` | `''` | Sub-path to the app within the repo (monorepo) |

```typescript
set('adonisjs_path', 'apps/api')
set('shared_files', ['.env', '.env.production'])
import '@catapultjs/deploy/recipes/adonisjs'
```

---

## `recipes/adonisjs_local`

```typescript
import '@catapultjs/deploy/recipes/adonisjs_local'
```

Deprecated: alias of `recipes/adonisjs` with `build: { location: 'local' }` (same pipeline as before, prints a warning), except that production deps are still installed on the server. Prefer `recipes/adonisjs` with `local`, or `container` for native modules.

Local build + artifact upload. Same `ace:*` tasks as `adonisjs`. Copies `package.json`, lockfile, and optionally `pnpm-workspace.yaml`, `.npmrc`, `ecosystem.config.cjs` into the local `build/` before uploading.

| Task | Inserted | Description |
| --- | --- | --- |
| `deploy:build` | before `deploy:lock` | Runs `node ace build` locally |
| `deploy:update_code` | — | Uploads local build output to `releases/<release>` |
| `deploy:install` | after `deploy:shared` | Installs prod dependencies in the release |
| `ace:migration:run` | before `deploy:publish` | Runs `node ace migration:run --force` |
| `ace:migration:rollback` | manual | Runs `node ace migration:rollback` |
| `ace:migration:status` | manual | Runs `node ace migration:status` |
| `ace:list:routes` | manual | Runs `node ace list:routes` |

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `writable_dirs` | `string[]` | `['storage', 'logs', 'tmp']` | Created in `shared/` at setup |
| `shared_dirs` | `string[]` | `['storage', 'logs']` | Symlinked into each release |
| `shared_files` | `string[]` | `['.env']` | Symlinked into each release |
| `adonisjs_path` | `string` | `''` | Sub-path to the app (monorepo) |
| `source_path` | `string` | `<adonisjs_path>/build/.` | Local build directory to upload |

---

## `recipes/nestjs`

```typescript
import '@catapultjs/deploy/recipes/nestjs'
```

Remote build for NestJS applications. Does not override `deploy:update_code` — pair with `git` or `rsync`.

Uses the default Node.js install/build tasks: install dependencies in `{{release_path}}`, then run the package manager build script.

| Task | Inserted | Description |
| --- | --- | --- |
| `deploy:install` | after `deploy:update_code` | Installs dependencies in the release |
| `deploy:build` | after `deploy:install` | Runs the default `deploy:build` task (`<pm> run build`) |

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `shared_files` | `string[]` | `['.env']` | Symlinked into each release |

```typescript
import '@catapultjs/deploy/recipes/git'
import '@catapultjs/deploy/recipes/nestjs'
import '@catapultjs/deploy/recipes/pm2'
```

PM2 entry:

```javascript
{
  name: 'nest',
  cwd: path.join(deployPath, 'current'),
  script: 'node',
  args: 'dist/main.js',
}
```

---

## `recipes/tanstack`

```typescript
import '@catapultjs/deploy/recipes/tanstack'
```

Remote build for TanStack Start applications. Does not override `deploy:update_code` — pair with `git` or `rsync`.

Uses the default Node.js install/build tasks: install dependencies in `{{release_path}}`, then run the package manager build script. `.env` is shared by default.

For Vite-based TanStack Start deployments on Node.js, use Nitro with the `node-server` preset and start the generated `.output/server/index.mjs` file.

| Task | Inserted | Description |
| --- | --- | --- |
| `deploy:install` | after `deploy:update_code` | Installs dependencies in the release |
| `deploy:build` | after `deploy:install` | Runs the default `deploy:build` task (`<pm> run build`) |

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `shared_files` | `string[]` | `['.env']` | Symlinked into each release |

```typescript
// vite.config.ts
import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import { nitro } from 'nitro/vite'
import viteReact from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [tanstackStart(), nitro({ preset: 'node-server' }), viteReact()],
})
```

```json
{
  "scripts": {
    "build": "vite build",
    "start": "node .output/server/index.mjs"
  }
}
```

PM2 environment should pass host/port explicitly:

```javascript
env: {
  NODE_ENV: 'production',
  HOST: '0.0.0.0',
  HOSTNAME: '0.0.0.0',
  NITRO_HOST: '0.0.0.0',
  PORT: 3000,
  NITRO_PORT: 3000,
}
```

Upstream hosting docs: https://tanstack.com/start/latest/docs/framework/react/guide/hosting#nodejs--docker

---

## `recipes/nuxt`

```typescript
import '@catapultjs/deploy/recipes/nuxt'
```

For a static site, use `build: { location: 'local', static: true }`. The build runs before the deployment lock and Catapult uploads the generated artifact. Remove the Git transfer recipe for static exports. See [Static site exports](https://catapultjs.com/guide/build#static-site-exports).

Remote build. Does not override `deploy:update_code` — pair with `git` or `rsync`.

| Task | Inserted | Description |
| --- | --- | --- |
| `deploy:build` | — | Overrides the built-in build task, runs `nuxt build` |
| `nuxt:generate` | — | Runs `nuxt generate` (manual) |

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `shared_files` | `string[]` | `['.env']` | Symlinked into each release |
| `nuxt_path` | `string` | `''` | Sub-path to the Nuxt app (monorepo) |
| `source_path` | `string` | `''` | Used as default for `nuxt_path` |

```typescript
set('nuxt_path', 'apps/web')
import '@catapultjs/deploy/recipes/nuxt'
```

PM2 entry:

```javascript
{
  name: 'nuxt',
  cwd: path.join(deployPath, 'current'),
  script: '.output/server/index.mjs',
}
```

For static Nuxt sites, use this recipe with `build: { location: 'local', static: true }`.

---

## `recipes/nuxt_static`

Deprecated. Use `recipes/nuxt` with `build: { location: 'local', static: true }`. Existing configs still work. See the [static site export guide](https://catapultjs.com/guide/build#static-site-exports).

```typescript
import '@catapultjs/deploy/recipes/nuxt_static'
```

Local generation for static Nuxt sites. Sets `source_path` to `./.output/public/.` and runs `nuxt generate` before the remote lock step.

Uses the built-in `deploy:update_code` task by default, which transfers `source_path` over SSH (tar stream for directories). Import `rsync` only if rsync-based transfers are preferred. Do not combine with `git`.

| Task | Inserted | Description |
| --- | --- | --- |
| `deploy:build` | before `deploy:lock` | Runs `nuxt generate` locally |

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `source_path` | `string` | `'./.output/public/.'` | Local generated output directory to transfer |

```typescript
import '@catapultjs/deploy/recipes/nuxt_static'
```

Optional rsync transfer:

```typescript
import '@catapultjs/deploy/recipes/nuxt_static'
import '@catapultjs/deploy/recipes/rsync'
```

---

## `recipes/nextjs`

```typescript
import '@catapultjs/deploy/recipes/nextjs'
```

For a static site, use `build: { location: 'local', static: true }`. The build runs before the deployment lock and Catapult uploads the generated artifact. Remove the Git transfer recipe for static exports. See [Static site exports](https://catapultjs.com/guide/build#static-site-exports).

`build.location`: `remote` (default) builds on the server and does not override `deploy:update_code` — pair with `git` or `rsync`. `local` builds the standalone server before `deploy:lock` and uploads it (traced `node_modules` from this machine: native modules such as sharp break across platforms). `container` builds in `node:<server major>-bookworm` for the server platform: native modules match; project `node_modules`/`.next` untouched. With `local`/`container`: release root = standalone output (PM2 `script: 'server.js'`), no install/build on the server, `nextjs_server_path` applies.

After `next build`, the recipe symlinks `public` and `.next/static` into `.next/standalone/` when the standalone output directory exists.

| Task | Inserted | Description |
| --- | --- | --- |
| `deploy:build` | after `deploy:shared` | Runs `next build` and prepares standalone output symlinks |

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `shared_files` | `string[]` | `['.env']` | Symlinked into each release |
| `nextjs_path` | `string` | `''` | Sub-path to the Next.js app (monorepo) |
| `nextjs_out_path` | `string` | `'.next/standalone/'` | Standalone output path receiving `public` and `.next/static` symlinks |
| `source_path` | `string` | `''` | Used as default for `nextjs_path` |

```typescript
set('nextjs_path', 'apps/web')
import '@catapultjs/deploy/recipes/nextjs'
```

Enable standalone output in `next.config.*`:

```typescript
export default {
  output: 'standalone',
}
```

Next.js creates `.next/standalone/server.js` for standalone deployments. It does not copy `public` or `.next/static` into the standalone directory by default; this recipe links them into the standalone output after the build.

PM2 entry:

```javascript
{
  name: 'next',
  cwd: path.join(deployPath, 'current'),
  script: '.next/standalone/server.js',
}
```

Upstream output docs: https://nextjs.org/docs/pages/api-reference/config/next-config-js/output

---

## `recipes/nextjs_local`

```typescript
import '@catapultjs/deploy/recipes/nextjs_local'
```

Deprecated: alias of `recipes/nextjs` with `build: { location: 'local' }` (same pipeline, prints a warning). Prefer `recipes/nextjs` with `local`, or `container` for native modules.

Requires `output: 'standalone'`. Runs the configured package manager's `next build`
locally before `deploy:lock`, then uploads standalone contents in
`deploy:update_code`. Includes traced runtime dependencies; no remote install or build.
Do not combine with `git`, `rsync`, `nextjs`, or `nextjs_static`.

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `nextjs_path` | `string` | `''` | Local application directory |
| `nextjs_out_path` | `string` | `'.next/standalone'` | Output directory relative to the app or absolute |
| `nextjs_server_path` | `string` | `'server.js'` | Server entry relative to the output root |
| `shared_files` | `string[]` | `['.env']` | Default only when not configured |

Copies `.next/static` and optional `public` alongside the server entry, and optional
`ecosystem.config.cjs` to the output root. Fails before upload if the server is missing.
Run `node server.js` from `current`; add PM2 or systemd explicitly for process management.
For monorepos with workspace tracing, e.g. `apps/web`, set `nextjs_path: 'apps/web'`
and `nextjs_server_path: 'apps/web/server.js'`, and run that nested server entry.
`nextjs_upload_archive` is deprecated and ignored (warning): the core upload already
sends the standalone output as one tar stream.
The entire standalone tree is preserved. Build-time env must be available locally;
runtime env belongs in the process manager. Build native dependencies on a platform
compatible with the server. The app's static assets are read from `.next/static`.

---

## `recipes/nextjs_static`

Deprecated. Use `recipes/nextjs` with `build: { location: 'local', static: true }`. Existing configs still work. See the [static site export guide](https://catapultjs.com/guide/build#static-site-exports).

```typescript
import '@catapultjs/deploy/recipes/nextjs_static'
```

Local build for static Next.js export. Sets `source_path` to `./out/.` and runs `next build` before the remote lock step.

Uses the built-in `deploy:update_code` task by default, which transfers `source_path` over SSH (tar stream for directories). Import `rsync` only if rsync-based transfers are preferred.

| Task | Inserted | Description |
| --- | --- | --- |
| `deploy:build` | before `deploy:lock` | Runs `next build` locally |

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `source_path` | `string` | `'./out/.'` | Local static export directory to transfer |

```typescript
import '@catapultjs/deploy/recipes/nextjs_static'
```

Optional rsync transfer:

```typescript
import '@catapultjs/deploy/recipes/nextjs_static'
import '@catapultjs/deploy/recipes/rsync'
```

Enable static export in `next.config.*`:

```typescript
export default {
  output: 'export',
}
```

---

## `recipes/directus`

```typescript
import '@catapultjs/deploy/recipes/directus'
```

DB migrations and schema snapshots. Does not override `deploy:update_code` — pair with `git` or `rsync`. All tasks are manual (not inserted automatically).

| Task | Inserted | Description |
| --- | --- | --- |
| `directus:database:migrate` | manual | Runs `directus database migrate:latest` |
| `directus:snapshot:create` | manual | Runs `directus schema snapshot <directus_snapshot_path>` |
| `directus:snapshot:apply` | manual | Runs `directus schema apply -y <directus_snapshot_path>` |

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `writable_dirs` | `string[]` | `['uploads']` | Created in `shared/` at setup |
| `shared_dirs` | `string[]` | `['uploads']` | Symlinked into each release |
| `shared_files` | `string[]` | `['.env']` | Symlinked into each release |
| `directus_path` | `string` | `''` | Sub-path to the Directus app (monorepo) |
| `directus_snapshot_path` | `string` | `'./snapshot.yaml'` | Snapshot file path used by schema tasks |

```typescript
set('directus_path', 'apps/cms')
set('directus_snapshot_path', './database/snapshot.yaml')
import '@catapultjs/deploy/recipes/directus'
```

---

## `recipes/caddy`

```typescript
import '@catapultjs/deploy/recipes/caddy'
```

Manages Caddy configuration. Does not deliver application code or insert tasks into the deployment pipeline. To reload Caddy after publishing, add `after('deploy:publish', 'caddy:reload')` explicitly. Service management is intentionally separate; combine with `recipes/systemd` and set `systemd_service` to `caddy` when Caddy is managed by systemd.

> [!WARNING]
> Caddy must be able to traverse every parent directory of the configured web root and read the published files. Deploying under a private home directory such as `/home/deploy/...` may require extra permissions or ACLs. Prefer a web root under `/var/www/<app>` or `/srv/www/<app>` for static sites. On the server, use `namei -l /path/to/current/index.html` to inspect which directory blocks access.

| Task | Inserted | Description |
| --- | --- | --- |
| `caddy:reload` | manual | Validates and reloads Caddy |
| `caddy:validate` | manual | Runs `caddy validate` |
| `caddy:fmt` | manual | Formats the configured Caddyfile |
| `caddy:config:show` | manual | Displays the configured Caddyfile |
| `caddy:config:upload` | manual | Uploads a local Caddyfile, installs it, and validates it |

`onStatus` displays the Caddy version in `cata status`.

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `caddy_config_path` | `string` | `'/etc/caddy/Caddyfile'` | Remote Caddyfile path |
| `caddy_local_config_path` | `string` | `'./Caddyfile'` | Local Caddyfile for upload |
| `caddy_upload_path` | `string` | `caddy_config_path` | Remote upload destination; creates its parent directory if missing |
| `caddy_use_sudo` | `boolean` | `true` | Prefix privileged commands with `sudo` |
| `caddy_validate_before_reload` | `boolean` | `true` | Validate before reload |

```typescript
import { after } from '@catapultjs/deploy'
import '@catapultjs/deploy/recipes/caddy'

after('deploy:publish', 'caddy:reload')
```

To upload an imported site file, set `caddy_upload_path` to `/etc/caddy/sites/example.com.caddy`
and keep `caddy_config_path` pointing at `/etc/caddy/Caddyfile`. The main file must already
contain `import sites/*.caddy`. Upload installs the site file, then validates the main configuration
with its imports; it does not validate the site file in isolation or reload Caddy. A validation
failure fails the task but leaves the uploaded file on disk. All other Caddy tasks still target
`caddy_config_path`. Omitting `caddy_upload_path` preserves the existing single-file behavior.

Static imports are sufficient. JSON configs use `"after": { "deploy:publish": "caddy:reload" }`.

---

## `recipes/systemd`

```typescript
import '@catapultjs/deploy/recipes/systemd'
```

Generic systemd service management. Import only when the target host uses systemd.

Use `systemd_services` (non-empty string array) for several services; it takes precedence
over `systemd_service`. `systemd:restart` checks each service separately after restarting.
`systemd:check` performs this check manually. `cata status` reports activity for each service.

Set `systemd_unit_files` to local `.service` paths, then run `systemd:install` after setup.
It uploads units, installs them under `/etc/systemd/system/`, reloads the daemon and enables
them without starting them. Basenames must be unique; existing units are overwritten.
Additional manual tasks: `systemd:start`, `systemd:stop`, `systemd:enable`,
`systemd:disable`, and `systemd:daemon-reload`.

Explicitly add `systemd:restart` after `deploy:publish` to restart on deployment.
When present in the pipeline, it also runs after manual and automatic rollback,
before the application healthcheck. Units should resolve the application through `current`.

| Task | Inserted | Description |
| --- | --- | --- |
| `systemd:restart` | manual | Restarts the configured service |
| `systemd:reload` | manual | Reloads the configured service |
| `systemd:status` | manual | Shows `systemctl status` for the service |
| `systemd:logs` | manual | Shows recent `journalctl` lines for the service |

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `systemd_service` | `string` | `'app'` | systemd service name |
| `systemd_use_sudo` | `boolean` | `true` | Prefix privileged commands with `sudo` |
| `systemd_logs_lines` | `number` | `100` | Number of journal lines shown by `systemd:logs` |

```typescript
set('systemd_service', 'caddy')
import '@catapultjs/deploy/recipes/systemd'
```

---

## `recipes/pm2`

```typescript
import '@catapultjs/deploy/recipes/pm2'
```

Requires an `ecosystem.config.cjs` at the release root. Use absolute paths inside that file resolving through `current/` to avoid stale release references after a new deploy.

| Task | Inserted | Description |
| --- | --- | --- |
| `pm2:startOrReload` | after `deploy:publish` | Starts or reloads via `startOrReload --update-env` |
| `pm2:save` | after `pm2:startOrReload` | Persists the PM2 process list |
| `pm2:start` | manual | Starts PM2 processes |
| `pm2:reload` | manual | Zero-downtime reload |
| `pm2:restart` | manual | Hard restart |
| `pm2:stop` | manual | Stops all processes |
| `pm2:delete` | manual | Deletes all processes from PM2 |
| `pm2:logs` | manual | Displays the last 50 lines of logs |
| `pm2:list` | manual | Lists PM2 processes |
| `pm2:show` | manual | Shows detailed info for each app in `ecosystem.config.cjs` |

No store keys. `onStatus` displays the PM2 version in `cata status`.

```bash
npx cata task pm2:reload
npx cata task pm2:logs --host staging
```

---

## `recipes/redis`

```typescript
import '@catapultjs/deploy/recipes/redis'
```

All tasks are manual (not inserted automatically).

| Task | Inserted | Description |
| --- | --- | --- |
| `redis:db:flush` | manual | Flushes the configured Redis DB(s) |
| `redis:db:flush_all` | manual | Runs `redis-cli FLUSHALL` |

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `redis_db` | `number \| number[]` | `1` | DB index(es) flushed by `redis:db:flush` |

```typescript
set('redis_db', [0, 1, 2])
import '@catapultjs/deploy/recipes/redis'

// Insert before publish:
before('deploy:publish', 'redis:db:flush')
```

---

## `recipes/compose`

Experimental: options and behavior may change in a minor release.

```typescript
import '@catapultjs/deploy/recipes/compose'
```

Deploys a Compose stack with Docker or Podman. Owns its whole pipeline (no `deploy:update_code`): never combine with `git`, `rsync` or an application recipe. Full guide: https://catapultjs.com/guide/recipes/compose

Flow: validate config on the server, build `localhost/<container_image>:<release>` locally once for all hosts (server architecture), stream `save | gzip | ssh | load` (only re-tag when unchanged), write `compose.catapult.yml` pinning the release image with `pull_policy: never` for services with `build` or `image: <container_image>`, pull external images, run `compose_migrate` (blocks publication on failure), publish, `up -d --no-build`, wait for running/healthy containers (fails on crash or unhealthy, triggering auto rollback). Rollback runs `up` with the target release's files and override; refused if its manifest, override or image is missing.

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `container_engine` | `'docker' \| 'podman'` | detected (Podman first) | Server engine |
| `container_build_engine` | `'docker' \| 'podman'` | server engine if installed locally | Local build engine |
| `container_project` | `string` | `package.json` name | Compose project name (stable volumes/networks) |
| `container_image` | `string` | `container_project` | Release image repository, no registry/tag |
| `container_build` | `{ location, file, context, target, args, platform }` | `{}` | Build options; no secrets in `args`. `location: 'remote'`: rsync the context to `.catapult/build/` (ignore file of the server engine applied, `!` negations send everything) and build on each server natively; no transfer; incompatible with `platform` and registry transfer; rsync required on both sides. Podman: an `ENV`/`LABEL` using an ARG before any `RUN` keeps a cached stale value (Catapult warns) |
| `container_source` | `string` | none | Existing image pulled on the server instead of building |
| `container_compression` | `'gzip' \| 'zstd' \| 'none'` | `'gzip'` | Transfer compression |
| `container_transfer` | `'ssh' \| 'registry'` | `'ssh'` | `registry`: push once (build machine must be logged in), servers pull by digest and retag; digest in `release.json`, rollback re-pulls a missing image |
| `container_registry` | `{ repository, auth?: { username_env, password_env } }` | none | Required with `registry`. `auth` names local env vars; password sent via stdin to a temporary auth file removed after the pull; no auth = servers already logged in or public registry. Registry images are never deleted |
| `container_keep_local` | `number` | `2` | Local release images kept |
| `compose_files` | `string[]` | first of `compose.yaml`, `compose.yml`, `docker-compose.yaml`, `docker-compose.yml` | Relative paths |
| `compose_upload` | `string[]` | `[]` | Extra files/directories referenced by the stack |
| `compose_profiles` | `string[]` | `[]` | Profiles |
| `compose_services` | `string[]` | all | Services started and checked |
| `compose_image_services` | `string[]` | detected | Services pinned to the release image |
| `compose_migrate` | `{ service, command: string[] }` | none | `compose run --rm` before publication |
| `compose_remove_orphans` | `boolean` | `false` | `--remove-orphans` on up and rollback |
| `compose_wait_timeout` | `number` | `60` | Seconds to wait for readiness |
| `compose_logs_lines` | `number` | `100` | Lines for `compose:logs` |

Manual tasks: `compose:stop`, `compose:restart`, `compose:down` (keeps volumes), `compose:logs`, `compose:status`. Status queries the detected engine directly and lists running and stopped containers for `container_project`. Use `shared_files: ['.env']` and named volumes or `shared_dirs` for data. Add a `.containerignore` excluding `.env`. Set `init: true` on Node.js services (PID 1 ignores SIGTERM: 10 s per stop otherwise). A service sharing another's image inherits its `HEALTHCHECK`: use `healthcheck: { disable: true }` on workers. Migration failures report the command output. Readiness also fails on crash loops (restart count changing within 3 s, or 2 restarts while waiting). Server requirements (checked, never installed): Docker Compose plugin; or Podman with a compose provider (docker-compose needs `podman.socket` active, `compose:check` fails otherwise; podman-compose supported), `podman-restart.service` enabled for reboots, linger for rootless. Run `compose:down` before switching provider (container names differ). Podman drops `HEALTHCHECK` from OCI images (Docker containerd store builds): declare healthchecks in compose.yml. Cleanup only removes images the project recorded in `.catapult/images`.

---

## `recipes/container`

Experimental: options and behavior may change in a minor release.

```typescript
import '@catapultjs/deploy/recipes/container'
```

Runs containers from one image with Docker or Podman, without Compose. Owns its whole pipeline: never combine with `git`, `rsync` or an application recipe. Same image keys and flow as `recipes/compose` (local build once, SSH stream, `release.json`, cleanup). Full guide: https://catapultjs.com/guide/recipes/container

`container_services` maps names to options: `command` (string[]), `init` (boolean, recommended for Node.js), `healthcheck` (`false` disables the image HEALTHCHECK, for workers sharing the web image; or `{ cmd, interval?, timeout?, retries?, start_period? }` with a shell `cmd`, works where Podman drops the image healthcheck), `memory` (e.g. `512m`), `cpus` (e.g. `1.5`), `networks` (existing extra networks, checked, never created; Docker 25+), `options` (raw `run` flags; `--name`, `--network`, `--restart`, `--rm`, `--detach` refused; networks, limits and options also apply to the migration container), `entrypoint` (string), `user`, `env` (non-secret, written to `container/<service>.env` in the release, 0600), `env_file` (paths relative to the release, e.g. shared `.env`), `ports`, `volumes` (`./dir` resolves in the release: point to `shared_dirs` or use named volumes), `restart` (default `always`), `labels` (no `com.catapultjs.` prefix; not applied to the migration container). `blue_green: { ports: [a, b], container_port, health_path?, drain? (10) }` deploys a web service without downtime behind Caddy: new release in the idle slot (`<project>-<service>-a|b`, `127.0.0.1:<port>`), direct `health_path` check, upstream file `container_caddy_upstreams/<project>-<service>.caddy` (`to 127.0.0.1:<port>`, imported inside the site's `reverse_proxy {}` block) written with sudo, `caddy validate` + `caddy reload` (keys `caddy_config_path`, `caddy_use_sudo`), then `container:retire` (after `deploy:healthcheck`) drains and stops the old slot. Failure before retire = Caddy points back to the still-running old container. Workers stay in place; `ports` forbidden with `blue_green`; first activation has a short interruption. Containers are named `<container_project>-<service>` on a network named `<container_project>`; they are stopped, removed and recreated on each deploy (short interruption), removed services are removed, readiness is awaited (running/healthy). The manifest records the start options but never env values; rollback recreates the target release's containers.

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `container_services` | `Record<string, ServiceOptions>` | required | Services started from the release image |
| `container_migrate` | `{ service, command: string[] }` | none | One-off container before publication |
| `container_wait_timeout` | `number` | `60` | Seconds to wait for readiness |
| `container_stop_timeout` | `number` | `10` | Graceful stop delay |
| `container_logs_lines` | `number` | `100` | Lines per container for `container:logs` |

Manual tasks: `container:start`, `container:stop`, `container:restart`, `container:remove` (keeps volumes and network), `container:logs`, `container:status`. Podman reboots need `podman-restart.service` enabled (checked, warning only); rootless needs linger.

## `recipes/quadlet`

Experimental: options and behavior may change in a minor release.

```typescript
import '@catapultjs/deploy/recipes/quadlet'
```

Runs the release image as systemd services with Podman Quadlet. Owns its whole pipeline: never combine with `git`, `rsync` or an application recipe. Same image keys and flow as `recipes/compose` (local build once, SSH stream, `release.json`, cleanup); `container_engine` is forced to `podman`. Full guide: https://catapultjs.com/guide/recipes/quadlet

Put `.container`, `.network`, `.volume`, `.pod` files in `quadlet_path` (flat, `.build`/`.image`/`.kube` and `ServiceName=` rejected). Prefix file names with the project (unit names are global; conflicts with another project's files fail `quadlet:check`). Placeholders rendered per release: `{{image}}` (use `Image={{image}}`; another tag of the project repository is rejected), `{{release}}`, `{{release_path}}` (shared files linked, e.g. `EnvironmentFile={{release_path}}/.env`), `{{shared_path}}`, `{{base_path}}`, `{{project}}`; unknown placeholders fail. Catapult adds `com.catapultjs.project`/`service` labels to `.container` files, validates with the Quadlet generator (`-dryrun`) before the build, installs into `~/.config/containers/systemd/<project>/` (rootless) or `/etc/containers/systemd/<project>/` (SSH as root; sudo unsupported), daemon-reloads, restarts only changed units, uninstalls removed ones, waits for units active (crash loop: 2 `NRestarts` while waiting) and containers healthy. Boot via `[Install] WantedBy=default.target` (warned if missing, except oneshot). Use `PodmanArgs=--init` for Node.js and `HealthCmd=none` on workers sharing the web image. No pre-publication migration: use a oneshot `.container` (`Type=oneshot`, `RemainAfterExit=yes`) required by services. Rollback reinstalls the target's rendered files after `reset-failed`.

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `quadlet_path` | `string` | `'quadlet'` | Local directory of Quadlet files |
| `quadlet_wait_timeout` | `number` | `60` | Seconds to wait for readiness |
| `quadlet_logs_lines` | `number` | `100` | Journal lines for `quadlet:logs` |

Manual tasks: `quadlet:start`, `quadlet:stop`, `quadlet:restart`, `quadlet:uninstall` (keeps volumes), `quadlet:logs` (journalctl), `quadlet:status`. Requirements: Podman 4.4+, systemd, cgroups v2 and linger for rootless.

---

## `recipes/laravel_go`

```typescript
import '@catapultjs/deploy/recipes/laravel_go'
```

Experimental: options and behavior may change in a minor release (Laravel Go is in beta). Deploys a Laravel Go binary (views and migrations embedded). Owns its pipeline; do not combine with an application recipe. Omit `build` for the default remote build. Set `build.static: true` in any build location to require a static binary. Catapult cross-compiles with `CGO_ENABLED=0 GOOS=linux GOARCH=<server>` from the workstation or CI, including macOS. With `build.static: false`, Go builds with cgo. When the option is omitted, local builds use `laravel_go_cgo` (default `false`) and other builds keep the Go environment defaults. Cross-building with cgo requires the target C toolchain. Catapult checks the ELF architecture and delivers the binary and any available `public/` or `bootstrap/ssr/` directories. Add `/.catapult` to `.gitignore` for the staged local binary. Assets build once locally. `remote` remains the recipe default and builds from delivered source with Go and Node.js on the server. See [Build configuration](https://catapultjs.com/guide/build) for shared options. `laravel:check` requires `shared/.env` with `APP_KEY`. Migrations: `./<binary> migrate --force` in the new release before publication by default on each host. Remove `laravel:migrate` to skip migrations or `laravel:assets` to skip frontend builds. Use a custom task to target a single migration host. Defaults `shared_files: ['.env']`, `shared_dirs: ['storage']`. No process manager imposed: add `recipes/systemd`, `systemd_unit_files` + `before('deploy:publish', 'systemd:install')` and `after('deploy:publish', 'systemd:restart')` (units with `WorkingDirectory=<deployPath>/current`, `ExecStart=.../current/app` and `app queue:work`); scheduler via cron `./app schedule:run`. Small servers: `build.env: { GOFLAGS: '-p=1' }`. See `examples/laravel-go/deploy.config.<location>.ts` for each build location, or `deploy.config.example.json` in the same directory for a minimal remote build. Full guide: https://catapultjs.com/guide/recipes/laravel_go

Use `build.binary` to name the executable in the release in any build location. The default is `app`. Catapult uses that name for migrations. Match it in the process manager command.

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `laravel_go_cgo` | `boolean` | `false` | cgo for local builds |

---

## `recipes/laravel_rust`

```typescript
import '@catapultjs/deploy/recipes/laravel_rust'
```

Experimental (Laravel Rust is in beta). Same pipeline and keys as `laravel_go`. Cargo binary selected from `Cargo.toml` (`[[bin]]`, else package) or `laravel_rust_bin`; `cargo build --release --locked` (commit `Cargo.lock`). Delivers the binary and any available `public/`, `resources/views/` or `bootstrap/ssr/` directories. Remove `laravel:assets` for an API without a frontend. Omit `build` for the default remote build. Set `build.static: true` in any build location to require a static binary. Catapult builds natively on matching Linux platforms or selects Cargo's GNU target for a glibc x64/ARM64 server. Install the Rust target and configure its linker and C toolchain with a compatible glibc. Catapult reads the cross-built binary from `target/<triple>/release/` or the corresponding path under `CARGO_TARGET_DIR` and checks its ELF architecture. `remote` remains the recipe default and needs Rust, a C compiler and Node.js on the server. Use `build.env: { CARGO_BUILD_JOBS: '1' }` to limit Cargo parallelism. See [Build configuration](https://catapultjs.com/guide/build) for shared options. No `queue:restart`: restart worker units. `.env` also sets `DB_CONNECTION`. See `examples/laravel-rust/deploy.config.<location>.ts` for each build location, or `deploy.config.example.json` in the same directory for a minimal remote build. Full guide: https://catapultjs.com/guide/recipes/laravel_rust

Use `build.binary` to name the executable in the release in any build location. The default is the selected Cargo binary name. `laravel_rust_bin` selects the Cargo output and `build.binary` names the deployed file. Catapult uses that name for migrations. Match it in the process manager command.

### Static builds with musl

Use `build.static: true` to require a static executable. Install the musl target and C toolchain where Cargo runs, including inside the builder image for container builds. If the option is omitted, `laravel_rust_musl` controls musl target selection for local builds. See [Rust musl setup](https://catapultjs.com/guide/build#rust-musl-setup) for toolchain prerequisites and the config example.

---

## Monorepo pattern

Keep the transfer recipe (`git` or `rsync`) and override `deploy:install`/`deploy:build` paths via `set()`:

```typescript
import { defineConfig, set, before } from '@catapultjs/deploy'
import '@catapultjs/deploy/recipes/git'
import '@catapultjs/deploy/recipes/nuxt'
import '@catapultjs/deploy/recipes/directus'
import '@catapultjs/deploy/recipes/pm2'
import '@catapultjs/deploy/recipes/redis'

set('nuxt_path', 'apps/web')
set('directus_path', 'apps/cms')
set('directus_snapshot_path', './database/snapshot.yaml')
set('redis_db', 2)

before('deploy:publish', 'redis:db:flush')

export default defineConfig({
  hosts: [{ name: 'production', ssh: 'deploy@example.com', deployPath: '/home/deploy/acme', branch: 'main' }],
})
```

`deploy:install` (inserted by `nuxt`/`directus`) runs at the workspace root `{{release_path}}` by default — no override needed for standard monorepos.

For first-time systemd setup, insert `systemd:install` before `deploy:publish` and `systemd:restart` after publication. Run setup, then deploy. Manual `cata task systemd:install` requires an existing current release. Installation overwrites configured unit files and requires permission to install them.


## Custom tasks in build containers

With `build.location: 'container'`, the default pipeline opens a build container per host. Use `await container(command, { cwd? })` in TypeScript or a `{ "container": { "command": "..." } }` task step in JSON.

- Next.js and AdonisJS: attach custom generation before `deploy:build` and packaging after it. The recipe prepares the container and runs the build before `deploy:update_code`. Packaging can edit the assembled standalone directory or AdonisJS `build/`. Keep `deploy:shared` after upload. AdonisJS skips the default `deploy:install` step in container builds because the artifact includes production dependencies.
- Laravel Go and Rust: the recipe prepares the container between `laravel:assets` and `native:build`. Use custom tasks before or after `native:build` and before `native:upload`. The binary is in `$CATAPULT_OUT`, and the included project files come from the container workspace.

Catapult removes the container when the deployment ends, including on failure.
