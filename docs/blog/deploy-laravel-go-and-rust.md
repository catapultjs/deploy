---
title: Deploy Laravel Go and Laravel Rust over SSH
date: 2026-12-05
author: Jérémy Chaufourier
description: Build Laravel Go and Laravel Rust on the server, locally, or in a container and deploy the Linux executable over SSH with Catapult.
---

# Deploy Laravel Go and Laravel Rust over SSH

[Laravel Go](https://laravel.com/go) and [Laravel Rust](https://laravel.com/rust) bring the Laravel developer experience to compiled languages. Catapult builds a Linux executable, delivers it over SSH and can run your migrations before switching to the new release.

## Choose where to build

Both recipes use the same [build configuration](/guide/container-builds). Omit `build` to compile on the server. Select `local` for a workstation or CI runner with the required toolchain, or `container` to compile in a local builder image for the server platform. The deployed application runs directly on the server.

| `build.location`   | What Catapult delivers                                      |
| ------------------ | ----------------------------------------------------------- |
| `remote` (default) | Source code. The server builds it in the new release.       |
| `local`            | The executable built on your workstation or CI runner.      |
| `container`        | The executable built in a local Docker or Podman container. |

For a remote build, `hosts[].bin` can point Catapult to a specific `go`, `cargo` or package manager executable on that host. [Remote builds](/guide/container-builds#remote-builds)

## Build a static executable

Set `build.static: true` in any of the three modes. Go builds with `CGO_ENABLED=0`. Rust uses the musl target for Linux x64 or ARM64. Install the Rust target and any required musl C toolchain where Cargo runs, including in the builder image for a container build. Catapult checks the executable’s architecture and rejects a binary with a dynamic loader before publication. [Static linking and musl setup](/guide/container-builds#static-linking)

## What gets deployed

- **Laravel Go** embeds its views and migrations in the executable. The default executable name is `app`.
- **Laravel Rust** embeds its migrations and reads views from `resources/views/` at runtime. The executable keeps the selected Cargo binary name by default.

For local and container builds, Catapult uploads the executable and any available frontend directories. For an API without a frontend, remove `laravel:assets` from the pipeline. Catapult skips frontend compilation and can publish the executable without those directories. For remote builds, the assets build runs in the release on the server.

Catapult runs the deployed executable with `migrate --force` before publication. A failed migration stops the deployment before `current` changes. The `.env` file and `storage/` are shared between releases. If you run migrations separately, remove `laravel:migrate` from the pipeline.

## Deploy a static Go binary with systemd

This example builds locally and uses `build.binary` to name the executable `server`. The systemd units use that same name, and Catapult uses it for migrations.

```typescript
// deploy.ts
import { after, before, defineConfig, set } from '@catapultjs/deploy'
import '@catapultjs/deploy/recipes/laravel_go'
import '@catapultjs/deploy/recipes/systemd'

set('build', { location: 'local', static: true, binary: 'server' })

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
Description=My Laravel application
After=network.target

[Service]
User=deploy
WorkingDirectory=/srv/myapp/current
ExecStart=/srv/myapp/current/server
Restart=always
TimeoutStopSec=25

[Install]
WantedBy=multi-user.target
```

The worker unit runs `/srv/myapp/current/server queue:work`. Adapt the host and paths, run `npx cata deploy:setup`, create `shared/.env` with the production settings, then run `npx cata deploy`. On rollback, Catapult switches `current` to the previous release and restarts the units.

For Laravel Rust, load `recipes/laravel_rust` and prepare the musl toolchain for the same static build. `laravel_rust_bin` selects which Cargo executable to deliver, and `build.binary` controls its name in the release. [Executable names](/guide/container-builds#executable-name)

## Complete examples

The [Laravel Go example](https://github.com/catapultjs/deploy/tree/main/examples/laravel-go) and the [Laravel Rust example](https://github.com/catapultjs/deploy/tree/main/examples/laravel-rust) include PostgreSQL settings, systemd units and a TypeScript configuration for each build location. Each also includes a minimal JSON configuration for a remote build. Follow the [Go recipe guide](/guide/recipes/laravel_go) or the [Rust recipe guide](/guide/recipes/laravel_rust) for the full setup.

## Beta on both sides

Laravel Go and Laravel Rust are in beta, and so are these recipes: commands, options and defaults may change. If you deploy with them, [tell us how it goes](https://github.com/catapultjs/deploy/issues).
