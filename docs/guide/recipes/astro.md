---
description: Build an Astro application on the server with the Catapult astro recipe.
---

# `recipes/astro`

[View source on GitHub](https://github.com/catapultjs/deploy/blob/main/recipes/astro.ts)

```typescript
import '@catapultjs/deploy/recipes/astro'
```

This recipe runs the Astro build on the server. It does not override `deploy:update_code`, so it uses the core upload by default. Import `git` or `rsync` if you want a different transfer.

See the [example Astro project](https://github.com/catapultjs/deploy/tree/main/examples/astro) for a complete setup, or go directly to [deploy.js](https://github.com/catapultjs/deploy/blob/main/examples/astro/deploy.js).

**Tasks**

| Task             | Inserted                   | Description                                              |
| ---------------- | -------------------------- | -------------------------------------------------------- |
| `deploy:install` | after `deploy:update_code` | Installs dependencies in the release                     |
| `deploy:build`   | after `deploy:shared`      | Overrides the built-in build task and runs `astro build` |

The recipe runs the build command from `{{release_path}}/{{astro_path}}`.

**Configuration**

| Key           | Type     | Default | Description                                     |
| ------------- | -------- | ------- | ----------------------------------------------- |
| `astro_path`  | `string` | `''`    | Sub-path to the Astro app within the repository |
| `source_path` | `string` | `''`    | Used as the default value for `astro_path`      |

```typescript
import { set } from '@catapultjs/deploy'

import '@catapultjs/deploy/recipes/astro'

set('astro_path', 'apps/web')
```

For standalone server output, make sure your Astro config uses the Node adapter in standalone mode:

```typescript
import { defineConfig } from 'astro/config'
import node from '@astrojs/node'

export default defineConfig({
  adapter: node({
    mode: 'standalone',
  }),
})
```

## Static sites

```typescript
set('build', { location: 'local', static: true })
```

Catapult runs `astro build` with a static Astro configuration on the build machine and publishes the contents of `dist/`. Install project dependencies on the build machine. The server serves the generated files through a web server. The default pipeline skips server dependency installation and shared-path linking for static sites.

See [Static site exports](../build#static-site-exports) for the shared options and migration from `astro_static`.
