---
title: Build Laravel Go and Laravel Rust locally and deploy over SSH
date: 2026-12-03
author: Jérémy Chaufourier
description: Cross-compile Laravel Go and Laravel Rust on your workstation or CI runner and deploy the binary over SSH with Catapult.
---

# Build Laravel Go and Laravel Rust locally and deploy over SSH

[Laravel Go](https://laravel.com/go) and [Laravel Rust](https://laravel.com/rust) bring the Laravel developer experience to compiled languages. Both are in beta, and both change what a deployment looks like: instead of shipping PHP sources and running Composer on the server, you ship a binary.

Catapult’s experimental [Laravel Go](/guide/recipes/laravel_go) and [Laravel Rust](/guide/recipes/laravel_rust) recipes can build the binary on your workstation or CI runner and upload it over SSH. Select a [static local build](/guide/container-builds#static-linking) in your deploy config:

```typescript
set('build', { location: 'local', static: true })
```

## Build for the server’s architecture

Catapult reads the server architecture before compiling and checks the resulting Linux ELF binary before upload.

- **Go** cross-compiles with `CGO_ENABLED=0`, `GOOS=linux` and `GOARCH` set to the server architecture. You can build from macOS too. [Go local builds](/guide/recipes/laravel_go#build-locally)
- **Rust** uses Cargo locally. With a static build, Catapult selects the musl target for a Linux x64 or ARM64 server. Install the Rust target and the musl C toolchain required by native crates. [Rust local builds](/guide/recipes/laravel_rust#build-locally)

For a Linux ARM64 server, run `rustup target add aarch64-unknown-linux-musl` on your build machine. Once the toolchain is configured, Catapult runs Cargo with `--target aarch64-unknown-linux-musl` and picks up the binary from the target-specific release directory.

## What gets deployed

- **Laravel Go** compiles to a single binary with its views and migrations embedded. Catapult delivers the binary and `public/`.
- **Laravel Rust** compiles to a binary with its migrations embedded, and reads its views from `resources/views/` at runtime. Catapult delivers the binary, `public/` and `resources/views/`.

Your package manager builds the frontend assets once on the machine running Catapult. Catapult runs the binary with `migrate --force` in the new release, before publication: a failed migration stops the deployment while the previous release keeps serving. `.env` and `storage/` are shared between releases.

For an application without a frontend, remove `laravel:assets` from the pipeline. If you manage migrations separately, remove `laravel:migrate`. In TypeScript, import `remove` from `@catapultjs/deploy` and call it with the task name after loading the recipe. In JSON, list the tasks to skip in the top-level `remove` array. Use a custom task to run migrations on a single host.

## A Laravel Go deployment

The recipes choose no process manager. With systemd, install your units from the project and restart them after publication:

```typescript
// deploy.ts
import { after, before, defineConfig, set } from '@catapultjs/deploy'
import '@catapultjs/deploy/recipes/laravel_go'
import '@catapultjs/deploy/recipes/systemd'

set('build', { location: 'local', static: true })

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
[Service]
User=deploy
WorkingDirectory=/srv/myapp/current
ExecStart=/srv/myapp/current/app
Restart=always
TimeoutStopSec=25
```

The worker unit runs `app queue:work`, and the scheduler runs every minute with cron or a systemd timer. Laravel Go stops gracefully on `SIGTERM`, so a restart lets requests in flight finish. A rollback switches `current` back, and `systemd:restart` restarts the units on the previous binary.

For Laravel Rust, the config is the same with `recipes/laravel_rust`: the binary takes the name of your Cargo package, or `laravel_rust_bin`.

## Complete examples

The repository includes two complete examples, with PostgreSQL, systemd units and deploy configs: [`examples/laravel-go`](https://github.com/catapultjs/deploy/tree/main/examples/laravel-go) and [`examples/laravel-rust`](https://github.com/catapultjs/deploy/tree/main/examples/laravel-rust).

## Build locations

| Location           | Laravel Go                                          | Laravel Rust                                         |
| ------------------ | --------------------------------------------------- | ---------------------------------------------------- |
| `local`            | Cross-compiles for Linux without cgo by default     | Builds locally or cross-compiles for glibc x64/ARM64 |
| `remote` (default) | Builds on the server with Go                        | Builds on the server with Rust and a C compiler      |
| `container`        | Builds in a local container for the server platform | Builds in a local container for the server platform  |

See [Container builds](/guide/container-builds#container-builds) for that setup.

## Beta on both sides

Laravel Go and Laravel Rust are in beta, and so are these recipes: commands, options and defaults may change. If you deploy with them, [tell us how it goes](https://github.com/catapultjs/deploy/issues).
