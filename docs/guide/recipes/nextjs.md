---
description: Build a Next.js application with the Catapult nextjs recipe.
---

# `recipes/nextjs`

[View source on GitHub](https://github.com/catapultjs/deploy/blob/main/recipes/nextjs.ts)

```typescript
import '@catapultjs/deploy/recipes/nextjs'
```

This recipe deploys a Next.js application. By default it runs the build on the server: it does not override `deploy:update_code`, so combine it with a transfer recipe such as `git` or `rsync`. It can also build a standalone server locally or in a local container, then upload it: see [Build location](#build-location).

It is designed for Next.js standalone output. After `next build`, it symlinks `public` and `.next/static` into `.next/standalone/` when that directory exists.

See the [example Next.js project](https://github.com/catapultjs/deploy/tree/main/examples/nextjs) for a complete setup, or go directly to [deploy.ts](https://github.com/catapultjs/deploy/blob/main/examples/nextjs/deploy.ts).

**Tasks**

| Task           | Inserted              | Description                                                                   |
| -------------- | --------------------- | ----------------------------------------------------------------------------- |
| `deploy:build` | after `deploy:shared` | Overrides the built-in build task, runs `next build`, and prepares standalone |

The recipe runs the build command from `{{release_path}}/{{nextjs_path}}`.

**Configuration**

| Key               | Type       | Default               | Description                                       |
| ----------------- | ---------- | --------------------- | ------------------------------------------------- |
| `shared_files`    | `string[]` | `['.env']`            | Files symlinked from `shared/` into each release  |
| `nextjs_path`     | `string`   | `''`                  | Sub-path to the Next.js app within the repository |
| `nextjs_out_path` | `string`   | `'.next/standalone/'` | Standalone output path receiving the symlinks     |
| `source_path`     | `string`   | `''`                  | Used as the default value for `nextjs_path`       |

```typescript
import { set } from '@catapultjs/deploy'

set('nextjs_path', 'apps/web')
import '@catapultjs/deploy/recipes/nextjs'
```

For standalone output, make sure your Next.js config enables it:

```typescript
const nextConfig = {
  output: 'standalone',
}

export default nextConfig
```

Next.js creates `.next/standalone/server.js` for standalone deployments. It does not copy `public` or `.next/static` into the standalone directory by default; this recipe links them into the standalone output after the build so the generated server can serve them.

For PM2, use the standalone server entry from the active release:

```javascript
const path = require('path')
const deployPath = '/home/deploy/myapp'

module.exports = {
  apps: [
    {
      name: 'next',
      cwd: path.join(deployPath, 'current'),
      script: '.next/standalone/server.js',
    },
  ],
}
```

## Build location

Set `build.location` to choose where the application is built:

| Location           | Build                                                                                  | Server needs                    |
| ------------------ | -------------------------------------------------------------------------------------- | ------------------------------- |
| `remote` (default) | `npm ci` and `next build` in the release, on the server                                | Node.js and the package manager |
| `local`            | `next build` on this machine, standalone output uploaded                               | Node.js                         |
| `container`        | `next build` in a Node.js container of the server platform, standalone output uploaded | Node.js                         |

See [Container builds](../container-builds) for engine and image settings, custom tasks, and cross-architecture builds.

```typescript
set('build', { location: 'container' })
```

With `local` and `container`, Catapult builds before the upload, copies `.next/static`, `public` and an optional `ecosystem.config.cjs` next to the standalone `server.js`, and uploads the standalone output as the release: no transfer recipe, no install and no build run on the server. Run the server from the release root (`script: 'server.js'` with PM2).

**`local`** uploads the dependencies traced from your `node_modules`. Native modules (`sharp`, `bcrypt`, `better-sqlite3`) installed on macOS or for another architecture then fail on the server: use `container` instead.

**`container`** builds native modules for the server's platform and Node.js version. Your local `node_modules` and `.next` directories are untouched, and Catapult keeps the npm cache in a volume.

| Key                  | Type     | Default       | Description                                                                  |
| -------------------- | -------- | ------------- | ---------------------------------------------------------------------------- |
| `build`              | `object` | `remote`      | `{ location, image?, engine?, env? }`                                        |
| `nextjs_server_path` | `string` | `'server.js'` | Server entry relative to the standalone output, with `local` and `container` |

`build.env` passes variables to the install and the build in every location: exported on the server with `remote`, set on this machine with `local`, passed to the container with `container`. For example, to cap the memory of the build:

```typescript
set('build', { location: 'remote', env: { NODE_OPTIONS: '--max-old-space-size=1024' } })
```

The cap makes a build that needs more memory fail with `JavaScript heap out of memory` instead of exhausting the server. On a small server, building elsewhere with `local` or `container` avoids the problem.

Before building, in every location, Catapult checks the Node.js version of the server against the `engines.node` requirements of your `package.json` and of `next` (read from the lockfile), and stops the deployment when the server is too old.

`recipes/nextjs_local` is deprecated: it is `recipes/nextjs` with `build: { location: 'local' }`.

### Custom tasks in the build container

With `build.location: 'container'`, `nextjs:prepare` opens the build container and installs dependencies. See [Custom tasks in the build container](../container-builds#custom-tasks-in-the-build-container) for hooks and a JSON example.

If you replace the pipeline completely, keep `nextjs:prepare` before the build tasks and `deploy:update_code` after them. You can place `deploy:prepare_build` explicitly to choose when the container starts.

With `local` and `container`, the standalone output is sent as one compressed tar stream over SSH. `nextjs_upload_archive` is deprecated: it is ignored with a warning.

See Next.js' [`output: 'standalone'` documentation](https://nextjs.org/docs/pages/api-reference/config/next-config-js/output) for the upstream standalone output details.

### Building for another CPU architecture

See [Building for another CPU architecture](../container-builds#building-for-another-cpu-architecture) for emulation setup and a preflight command.
