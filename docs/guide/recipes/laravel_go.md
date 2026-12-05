---
description: Deploy a Laravel Go application as a single binary, built for the server platform, with assets, migrations and rollback.
---

# `recipes/laravel_go`

::: warning Experimental
This recipe is experimental, and Laravel Go is in beta: options, defaults and behavior may change in a minor release. Report issues and feedback on [GitHub](https://github.com/catapultjs/deploy/issues).
:::

[View source on GitHub](https://github.com/catapultjs/deploy/blob/main/recipes/laravel_go.ts)

```typescript
import '@catapultjs/deploy/recipes/laravel_go'
```

See the [example Laravel Go project](https://github.com/catapultjs/deploy/tree/main/examples/laravel-go) for a complete setup, or go directly to [deploy.config.ts](https://github.com/catapultjs/deploy/blob/main/examples/laravel-go/deploy.config.ts) and its [systemd units](https://github.com/catapultjs/deploy/tree/main/examples/laravel-go/deploy).

This recipe deploys a [Laravel Go](https://laravel.com/go) application. Laravel Go compiles to a single binary with its views and migrations built in: Catapult builds it for the platform of the server, delivers it with the frontend assets, runs the migrations and publishes the release. The recipe owns its pipeline: do not combine it with an application recipe.

## Quick start

Install Go 1.27+, Node.js and npm on the server. With the default settings, Catapult uploads the source over SSH and builds the application in the new release.

```typescript
// deploy.ts
import { after, before, defineConfig, set } from '@catapultjs/deploy'
import '@catapultjs/deploy/recipes/laravel_go'
import '@catapultjs/deploy/recipes/systemd'

// The recipe chooses no process manager: install and restart the systemd units.
set('systemd_services', ['myapp-server', 'myapp-worker'])
set('systemd_unit_files', ['deploy/myapp-server.service', 'deploy/myapp-worker.service'])
before('deploy:publish', 'systemd:install')
after('deploy:publish', 'systemd:restart')

export default defineConfig({
  hosts: [
    {
      name: 'production',
      ssh: 'deploy@example.com',
      deployPath: '/srv/myapp',
      healthcheck: { url: 'http://127.0.0.1:8000/up', retries: 10 },
    },
  ],
})
```

```ini
# deploy/myapp-server.service
[Unit]
Description=myapp server
After=network.target

[Service]
User=deploy
WorkingDirectory=/srv/myapp/current
ExecStart=/srv/myapp/current/app
Restart=always
TimeoutStopSec=25

[Install]
WantedBy=multi-user.target
```

```ini
# deploy/myapp-worker.service: same unit, running the queue worker
ExecStart=/srv/myapp/current/app queue:work
```

Run `npx cata deploy:setup`, create `shared/.env` on the server with the production settings, then run `npx cata deploy`:

```ini
# /srv/myapp/shared/.env
APP_ENV=production
APP_DEBUG=false
APP_KEY=base64:...        # ./app key:generate --show
APP_URL=https://example.com
DATABASE_URL=postgres://user:password@127.0.0.1/myapp
SERVER_PORT=8000
```

## Build locations

See [Build configuration](../container-builds) for the shared options. Add one of the following snippets to the quick start to select a location explicitly.

| Location           | Where the binary is built                    | Server needs              |
| ------------------ | -------------------------------------------- | ------------------------- |
| `remote` (default) | On the server, from the uploaded source      | Go 1.27+, Node.js and npm |
| `local`            | On your workstation or CI runner             | No build tools            |
| `container`        | In a local container for the server platform | No build tools            |

### Remote build

Catapult uploads the source and builds in the new release. The Go module and build caches live under `shared/.cache/`. To limit parallelism on a small server, set `build.env.GOFLAGS` to `-p=1`.

```typescript
set('build', { location: 'remote' })
```

### Local build {#build-locally}

```typescript
set('build', { location: 'local' })
```

Catapult cross-compiles for Linux from your build machine, including macOS. Omit cgo for Go-only dependencies. If you enable cgo for a cross-build, configure its target C compiler via `build.env.CC`. See [Static linking](../container-builds#static-linking) for how `build.static` and `laravel_go_cgo` interact.

Before delivery, Catapult checks that the built file is a Linux binary of the server architecture. A deployment targets one architecture: hosts of different architectures each get their own build.

Add `/.catapult` to your `.gitignore` for the staged local binary.

### Container build

```typescript
set('build', { location: 'container' })
```

Catapult builds in a local container for the server platform and uploads the binary. See [Container builds](../container-builds#container-builds) for setup and image options.

## How it works

1. `native:check` reads the platform of the server: architecture and glibc version.
2. `laravel:check` requires `shared/.env` with `APP_KEY`, and warns when `APP_ENV` is not `production`.
3. With `remote`, the source code is delivered to the release as usual (core upload by default, or the `git` and `rsync` recipes).
4. `laravel:assets` builds the frontend (`npm ci && npm run build`): once on this machine, or in the release with `remote`.
5. `native:build` builds the binary, and `native:upload` delivers it with `public/` to the release. Views and migrations are embedded in the binary.
6. `laravel:migrate` runs `./app migrate --force` in the new release, before publication: a failed migration stops the deployment.
7. `current` switches to the release, then your process manager restarts the application.

`shared_files: ['.env']` and `shared_dirs: ['storage']` are set by default. Units run from `current`, where the binary finds `public/` and `storage/`; Laravel Go stops gracefully on `SIGTERM` and leaves requests `SERVER_SHUTDOWN_TIMEOUT` seconds (20 by default) to finish.

**Pipeline**

`deploy:lock` → `native:check` → `laravel:check` → `deploy:release` → `laravel:code` → `deploy:shared` → `laravel:assets` → `deploy:prepare_build` → `native:build` → `native:upload` → `laravel:migrate` → `deploy:publish` → `deploy:log_revision` → `deploy:healthcheck` → `deploy:cleanup` → `deploy:unlock`

**Tasks**

| Task              | Inserted | Description                                               |
| ----------------- | -------- | --------------------------------------------------------- |
| `native:check`    | yes      | Reads the server platform, checks the build prerequisites |
| `laravel:check`   | yes      | Checks `shared/.env`                                      |
| `laravel:code`    | yes      | Delivers the source code, with `remote` only              |
| `laravel:assets`  | yes      | Builds the frontend assets                                |
| `native:build`    | yes      | Builds the binary for the server platform                 |
| `native:upload`   | yes      | Delivers the locally built binary and `public/`           |
| `laravel:migrate` | yes      | Runs the migrations before publication                    |

## Assets

Assets are built with the configured package manager. A local build runs once on this machine and delivers the result with `public/`. With `remote`, they are built in the release: the lockfile must install on the server platform, as `npm ci` refuses a `package-lock.json` missing the optional dependencies of Linux when it was generated on macOS.

Remove `laravel:assets` from the pipeline for an application without a frontend. Local and container builds upload `public/` and `bootstrap/ssr/` when present. Remove `laravel:migrate` when migrations are managed separately. For example, to skip both in JSON:

```json
{ "remove": ["laravel:assets", "laravel:migrate"] }
```

In TypeScript, import `remove` from `@catapultjs/deploy` and call `remove('laravel:assets')` or `remove('laravel:migrate')` after loading the recipe. A migration restricted to one host needs a custom task that checks the task context's `host.name`.

## Processes

The recipe does not choose a process manager. With systemd, install the units from the project with `systemd:install` before publication and restart them with `systemd:restart` after it, as in the quick start: manual and automatic rollbacks then restart them too. See [`recipes/systemd`](./systemd).

Run the scheduler every minute with cron or a systemd timer:

```
* * * * * cd /srv/myapp/current && ./app schedule:run >> /dev/null 2>&1
```

With Inertia SSR, make the `build` script of `package.json` also build the SSR bundle (`vp build && vp build --ssr`), set `INERTIA_SSR=true` and add a unit running `node bootstrap/ssr/app.js`: Node.js is then needed on the server. Catapult delivers `bootstrap/ssr/` when it exists. Reverb runs as another unit (`./app reverb:start`).

## Binary name

The executable defaults to `app`. See [Executable name](../container-builds#executable-name) to customize the name in the release.

## Configuration

| Key              | Type      | Default | Description                                       |
| ---------------- | --------- | ------- | ------------------------------------------------- |
| `laravel_go_cgo` | `boolean` | `false` | Controls local cgo when `build.static` is omitted |

All keys are available in [JSON configurations](/guide/json-configuration) with `"recipes": ["laravel_go", "systemd"]`.

## Rollback

`npx cata rollback` switches `current` back; with `systemd:restart` in the pipeline, the units restart on the previous binary. Migrations are not reversed: write migrations the previous release can still run against.

## Limitations

- Laravel Go is in beta: its commands and configuration may change.
- One architecture per build: hosts with different architectures are built separately.
- The application restarts in place: a short interruption happens on each deployment.
