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

The configure hook creates `config/deploy.ts` and `start/deploy.ts`, then registers the deployment command loader in `adonisrc.ts`. Run deployment commands from a checkout with development dependencies installed. The loader also works in CI with `NODE_ENV=production` when the package is installed. Other Ace commands remain available after `npm ci --omit=dev`.

### Upgrade an existing installation

1. Run `npm install --save-dev @catapultjs/adonisjs` and `node ace configure @catapultjs/adonisjs`. The configure hook keeps your deployment settings.
2. In `adonisrc.ts`, replace the previous deployment loader (`@catapultjs/adonisjs/commands` or `./start/deploy_commands.js`) with `() => import('./start/deploy.js')`.
3. In `config/deploy.ts`, replace the `defineConfig` call and runtime import with the type-only import and `satisfies DeployConfig` shown below.
4. Run `node ace list` and verify that `deploy:deploy`, `deploy:status`, and `deploy:rollback` are listed.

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

For `rsync`, `git`, and `upload`, install a supported Node.js version on the target. Set `processManager` to `'pm2'` or `'systemd'` if Catapult should reload or restart your configured service. Use `current/build/bin/server.js` with `rsync` or `git`, and `current/bin/server.js` with `upload`.

If your app has no Lucid integration or runs migrations separately, add `remove: ['ace:migration:run']` at the top level for `rsync`, `git`, or `upload`. For Compose, configure a migration job with `store.compose_migrate` if needed.

## Deploy and inspect a release

Make sure the SSH user can write to `deployPath`. For the example above, initialize the directory and place the production environment file at `/srv/my-app/shared/.env` on the target before deploying.

```bash
node ace deploy:setup --host production
node ace deploy --host production
node ace status --host production
node ace rollback --host production
```

You can also initialize the host and immediately deploy with `node ace deploy --setup --host production`. Place any required shared files on the host before using this option.

Use `node ace deploy:pipeline` to inspect the configured pipeline. To run a shell command over SSH, use `node ace deploy:run --host production 'uptime'`.

Deployments target all configured hosts by default. Repeat `--host` to select specific hosts. With multiple hosts and no `--host` flag, `deploy:status` and `deploy:run` prompt for a selection, and `deploy:ssh` prompts for one host.

See the [package README](https://github.com/catapultjs/adonisjs#readme) for custom tasks, process manager settings, and the full command list. The [AdonisJS recipe](./recipes/adonisjs) documents the underlying build settings and tasks.
