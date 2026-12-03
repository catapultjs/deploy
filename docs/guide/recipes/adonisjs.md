---
description: Deploy an AdonisJS application with the Catapult adonisjs recipe.
---

# `recipes/adonisjs`

[View source on GitHub](https://github.com/catapultjs/deploy/blob/main/recipes/adonisjs.ts)

```typescript
import '@catapultjs/deploy/recipes/adonisjs'
```

This recipe deploys an AdonisJS application. By default it runs the install, build, and migration steps on the server: it does not override `deploy:update_code`, so combine it with a transfer recipe such as `git` or `rsync`. It can also build locally or in a local container, then upload the build output: see [Build location](#build-location).

See the [example AdonisJS project](https://github.com/catapultjs/deploy/tree/main/examples/adonisjs) for a complete setup, or go directly to [deploy.ts](https://github.com/catapultjs/deploy/blob/main/examples/adonisjs/deploy.ts).

**Tasks**

| Task                     | Inserted                   | Description                                                                                                                            |
| ------------------------ | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `deploy:install`         | after `deploy:update_code` | Uses the built-in install task in the release directory                                                                                |
| `deploy:build`           | after `deploy:shared`      | Overrides the built-in build task to run `node ace build`, copy `package.json` and the lock file into `build/`, and create `build/tmp` |
| `ace:migration:run`      | before `deploy:publish`    | Runs `node ace migration:run --force`                                                                                                  |
| `ace:migration:rollback` | manual                     | Runs `node ace migration:rollback`                                                                                                     |
| `ace:migration:status`   | manual                     | Runs `node ace migration:status`                                                                                                       |
| `ace:list:routes`        | manual                     | Runs `node ace list:routes`                                                                                                            |

The recipe runs commands from `{{release_path}}/{{adonisjs_path}}`.

**Configuration**

| Key             | Type       | Default                      | Description                                                 |
| --------------- | ---------- | ---------------------------- | ----------------------------------------------------------- |
| `writable_dirs` | `string[]` | `['storage', 'logs', 'tmp']` | Directories created in `shared/` during `cata deploy:setup` |
| `shared_dirs`   | `string[]` | `['storage', 'logs']`        | Directories symlinked from `shared/` into each release      |
| `shared_files`  | `string[]` | `['.env']`                   | Files symlinked from `shared/` into each release            |
| `adonisjs_path` | `string`   | `''`                         | Sub-path to the AdonisJS app within the repository          |

```typescript
import { set } from '@catapultjs/deploy'

set('adonisjs_path', 'apps/api')
set('shared_files', ['.env', '.env.production'])

import '@catapultjs/deploy/recipes/adonisjs'
```

## Build location

Set `build.location` to choose where the application is built:

| Location           | Build                                                          | Production dependencies    | Server needs                    |
| ------------------ | -------------------------------------------------------------- | -------------------------- | ------------------------------- |
| `remote` (default) | `node ace build` in the release                                | installed on the server    | Node.js and the package manager |
| `local`            | `node ace build` on this machine, `build/` uploaded            | installed on this machine  | Node.js                         |
| `container`        | `node ace build` in a Node.js container of the server platform | installed in the container | Node.js                         |

```typescript
set('build', { location: 'container' })
```

With `local` and `container`, Catapult builds before the upload, copies `package.json`, the lock file, `.npmrc`, `pnpm-workspace.yaml` and `ecosystem.config.cjs` into `build/` with a `tmp/` directory, and uploads it as the release: no transfer recipe and no build run on the server. Migrations run from the release as usual.

**`local`** installs the production dependencies in `build/` on this machine, then uploads `source_path` (`<adonisjs_path>/build/.` by default): the server no longer runs the package manager. Native modules are then built for this machine: from macOS, or for a server of another architecture, use `container`. In CI on a Linux x64 runner, `local` suits Linux x64 servers (see [CI/CD](/guide/ci-cd#build-in-ci)).

**`container`** copies the project into a `node:<major>-bookworm` image, where `<major>` is the Node.js version of the server, runs `node ace build`, then installs the production dependencies in `build/`: native modules match the server, which no longer runs the package manager. Your `node_modules` and `build/` are not touched. Set `build.image` or `build.engine` as for [`nextjs`](./nextjs#build-location).

With `build.location: 'container'`, `adonisjs:prepare` opens the build container and installs dependencies. Attach [`container()` tasks](./nextjs#custom-tasks-in-the-build-container) before `deploy:build` to generate files or after it to check or modify `build/`. The recipe uploads the result after those tasks and skips the default `deploy:install` step, since the artifact already includes production dependencies.

When the build machine and server use different CPU architectures, the container engine must support executing the server architecture. See [Building for another CPU architecture](./nextjs#building-for-another-cpu-architecture) for the Podman setup on Fedora and a test to run before deploying.

`build.env` passes variables to the install and the build in every location, for example `NODE_OPTIONS`, as for [`nextjs`](./nextjs#build-location).

AdonisJS 7 requires Node.js 24 or later on the server. With `remote`, `node ace` also runs TypeScript files with the type stripping of Node.js: install an official Node.js build, as Debian and Ubuntu packages are built without it (`node -p process.features.typescript` prints `false`).

Before building, in every location, Catapult checks the Node.js version of the server against the `engines.node` requirements of your `package.json` and of `@adonisjs/core` (read from the lockfile): a server too old for the framework stops the deployment, for example `@adonisjs/core requires Node.js >=24.0.0, the server runs 22.22.1`.

`recipes/adonisjs_local` is deprecated. It builds locally like `build: { location: 'local' }`, but installs the production dependencies on the server; to keep that, build on the server with `remote` instead.
