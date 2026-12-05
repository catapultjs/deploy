---
description: Deploy a Laravel Rust application as a binary, built for the server platform, with views, assets, migrations and rollback.
---

# `recipes/laravel_rust`

::: warning Experimental
This recipe is experimental, and Laravel Rust is in beta: options, defaults and behavior may change in a minor release. Report issues and feedback on [GitHub](https://github.com/catapultjs/deploy/issues).
:::

[View source on GitHub](https://github.com/catapultjs/deploy/blob/main/recipes/laravel_rust.ts)

```typescript
import '@catapultjs/deploy/recipes/laravel_rust'
```

See the [example Laravel Rust project](https://github.com/catapultjs/deploy/tree/main/examples/laravel-rust) for a complete setup, or go directly to [deploy.config.ts](https://github.com/catapultjs/deploy/blob/main/examples/laravel-rust/deploy.config.ts) and its [systemd units](https://github.com/catapultjs/deploy/tree/main/examples/laravel-rust/deploy).

This recipe deploys a [Laravel Rust](https://laravel.com/rust) application. Laravel Rust compiles to a binary with its migrations built in, and reads its views from `resources/views/` at runtime: Catapult builds the binary for the platform of the server, delivers it with the views and the frontend assets, runs the migrations and publishes the release. The recipe manages the deployment pipeline.

## Quick start

Install Rust 1.99+, a C compiler, Node.js and npm on the server. With the default settings, Catapult uploads the source over SSH and builds the application in the new release.

```typescript
// deploy.ts
import { after, before, defineConfig, set } from '@catapultjs/deploy'
import '@catapultjs/deploy/recipes/laravel_rust'
import '@catapultjs/deploy/recipes/systemd'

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

The units are the same as for [`laravel_go`](./laravel_go#quick-start), with the binary named after your package: `ExecStart=/srv/myapp/current/example-app` and `example-app queue:work` for the worker. `shared/.env` also sets `DB_CONNECTION` (`postgres`, `mysql` or `sqlite`).

Commit `Cargo.lock` for builds with `--locked`. Run `npx cata deploy:setup`, create `shared/.env` with the production settings, then run `npx cata deploy`.

## Build locations

See [Build configuration](../container-builds) for the shared options. Add one of the following snippets to the quick start to select a location explicitly.

| Location           | Where the binary is built                    | Server needs                              |
| ------------------ | -------------------------------------------- | ----------------------------------------- |
| `remote` (default) | On the server, from the uploaded source      | Rust 1.99+, a C compiler, Node.js and npm |
| `local`            | On your workstation or CI runner             | No build tools                            |
| `container`        | In a local container for the server platform | No build tools                            |

### Remote build

Catapult uploads the source and builds in the new release, with `CARGO_TARGET_DIR` under `shared/.cache/cargo-target`. To limit parallelism on a small server, set `build.env.CARGO_BUILD_JOBS` to `1`.

```typescript
set('build', { location: 'remote' })
```

### Local build {#build-locally}

```typescript
set('build', { location: 'local' })
```

Catapult runs Cargo on your workstation or CI runner. For a GNU cross-build targeting Linux x64 or ARM64, install the matching Rust target and configure its C compiler and linker. For example, an ARM64 GNU target uses `aarch64-unknown-linux-gnu` and Cargo's `CARGO_TARGET_AARCH64_UNKNOWN_LINUX_GNU_LINKER` setting. Use a toolchain with a glibc compatible with the server.

#### Build a static binary with musl

Static Rust builds require the musl target and, for crates with C code, a musl C toolchain. See [Rust musl setup](../container-builds#rust-musl-setup) for the prerequisites and configuration.

Add `/.catapult` to your `.gitignore` for the staged local binary.

### Container build

```typescript
set('build', { location: 'container' })
```

Catapult builds in a local container for the server platform and uploads the binary. See [Container builds](../container-builds#container-builds) for setup and image options.

## How it works

- **Binary name**: read from `Cargo.toml`, the first `[[bin]]` target, else the package name. Set `laravel_rust_bin` to choose another one.
- **Delivered files**: local and container builds upload the binary and any available `public/`, `resources/views/` and `bootstrap/ssr/` directories. Remove `laravel:assets` from the pipeline for an API without a frontend.
- **Workers**: Laravel Rust has no `queue:restart`. Restart the worker units after each deployment, which `systemd:restart` does.
- **First build**: several hundred crates compile on the first build. Later builds reuse the caches and take seconds.

## Binary name

`laravel_rust_bin` selects the executable Cargo compiled. See [Executable name](../container-builds#executable-name) to customize the name in the release.

## Configuration

| Key                 | Type      | Default      | Description                                                  |
| ------------------- | --------- | ------------ | ------------------------------------------------------------ |
| `laravel_rust_bin`  | `string`  | `Cargo.toml` | Cargo binary selected for deployment                         |
| `laravel_rust_musl` | `boolean` | `false`      | Selects musl for local builds when `build.static` is omitted |

All keys are available in [JSON configurations](/guide/json-configuration) with `"recipes": ["laravel_rust", "systemd"]`.

Pipeline, tasks, assets, processes, scheduler and rollback work as for [`laravel_go`](./laravel_go#how-it-works).
