---
description: Deploy AdonisJS 7 applications from Ace with @catapultjs/adonisjs.
---

# Deploy AdonisJS with Ace

`@catapultjs/adonisjs` lets you deploy, inspect, and roll back an AdonisJS 7 application from your project's Ace CLI. It requires Node.js 24 or later.

## Install

Run this command from your AdonisJS project:

```bash
node ace add @catapultjs/adonisjs --dev
```

The configure hook creates `config/deploy.ts` and `start/deploy.ts`, then registers the deployment command loader in `adonisrc.ts`. Run the deployment commands from a checkout with development dependencies installed, including in CI.

## Configure a host

Edit `config/deploy.ts`:

```ts
import type { DeployConfig } from '@catapultjs/adonisjs'

export default {
  mode: 'rsync',
  hosts: [
    { name: 'production', ssh: 'deploy@example.com', deployPath: '/srv/my-app' },
  ],
  store: {
    shared_files: ['.env'],
  },
} satisfies DeployConfig
```

| Mode | Deployment |
| --- | --- |
| `rsync` | Syncs the local source and builds on the target. Install rsync on both machines. |
| `git` | Fetches the repository and builds on the target. Set `branch` on each host. |
| `upload` | Builds and installs production dependencies in a local Docker or Podman container by default, then uploads the release over SSH. Set `store.build.location` to `local` to build directly on the deploy machine. |
| `compose` | Deploys a container image using the project's Compose manifest. See the [Compose recipe](./recipes/compose). |

For `rsync`, `git`, and `upload`, configure a Node.js runtime and process manager on the target. Set `processManager` to `'pm2'` or `'systemd'` if Catapult should reload or restart your configured service. These modes run Lucid migrations by default. If your app has no Lucid integration or runs migrations separately, add `remove: ['ace:migration:run']` at the top level.

## Deploy and inspect a release

Make sure the SSH user can write to `deployPath`. For the example above, initialize the directory and place the production environment file at `/srv/my-app/shared/.env` on the target before deploying.

```bash
node ace deploy:setup --host production
node ace deploy:run --host production
node ace deploy:status --host production
node ace deploy:rollback --host production
```

Use `node ace deploy:pipeline` to inspect the configured pipeline. Commands that operate on multiple hosts target all configured hosts by default. Repeat `--host` to select specific hosts.

See the [package README](https://github.com/catapultjs/adonisjs#readme) for custom tasks, process manager settings, and the full command list. The [AdonisJS recipe](./recipes/adonisjs) documents the underlying build settings and tasks.
