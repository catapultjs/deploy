---
description: Deploy with Catapult from GitHub Actions using the official deploy-action.
---

# CI/CD

Use the official [catapultjs/deploy-action](https://github.com/catapultjs/deploy-action) to run `@catapultjs/deploy` inside GitHub Actions.

The action handles SSH setup, detects the package manager from the repository lockfile, installs project dependencies in the selected `working-directory`, and executes the requested Catapult command.

For a complete working example, see [batosai/demo-adonisjs-deployer](https://github.com/batosai/demo-adonisjs-deployer) and its [GitHub Actions runs](https://github.com/batosai/demo-adonisjs-deployer/actions).

## Minimal workflow

Use this workflow when the project dependencies can be installed with the runner defaults.

```yaml
name: Deploy

on:
  workflow_dispatch:

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: catapultjs/deploy-action@v0.5.0
        with:
          command: deploy
          config: deploy.ts
          private-key: ${{ secrets.DEPLOY_SSH_PRIVATE_KEY }}
          known-hosts: ${{ secrets.DEPLOY_KNOWN_HOSTS }}
          version: latest
```

## Workflow with a custom runtime

Add a runtime setup when your project needs a specific Node version or package-manager tooling. The action still installs dependencies automatically before running Catapult.

```yaml
name: Deploy

on:
  workflow_dispatch:

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: npm

      - uses: catapultjs/deploy-action@v0.5.0
        with:
          command: deploy
          config: deploy.ts
          private-key: ${{ secrets.DEPLOY_SSH_PRIVATE_KEY }}
          known-hosts: ${{ secrets.DEPLOY_KNOWN_HOSTS }}
          version: latest
          working-directory: .
          args: |
            -vvv
            -c config.ts
```

The action installs dependencies with the detected package manager:

- npm -> `npm ci`
- pnpm -> `pnpm install --frozen-lockfile`
- yarn -> `yarn install --immutable`
- bun -> `bun install --frozen-lockfile`

You can still prepare the runtime yourself before the action, for example with `actions/setup-node`, `pnpm/action-setup`, or Bun setup if your project needs a specific toolchain version.

## Build in CI

The runner already has the project dependencies installed by the action, so it can build the application and send a ready-to-run release: the server then needs no package manager, no dev dependencies and no build memory. Set [`build.location`](./container-builds#build-locations) to `local` in the recipes that support it:

```ts
import { defineConfig, set } from '@catapultjs/deploy'
import '@catapultjs/deploy/recipes/adonisjs'

set('build', { location: 'local' })
```

| Recipe                      | With `local` on the runner                                                 |
| --------------------------- | -------------------------------------------------------------------------- |
| `nextjs`                    | Standalone server built on the runner and uploaded                         |
| `adonisjs`                  | `build/` with its production dependencies installed on the runner          |
| `laravel_go`                | Binary cross-compiled for the server architecture                          |
| `laravel_rust`              | Binary built on the runner, for servers of the runner architecture only    |

Pick a runner of the server architecture: native modules installed on the runner (`sharp`, `bcrypt`) then suit the server. `ubuntu-latest` is Linux x64; for an arm64 server, run the job on a Linux arm64 runner such as `ubuntu-24.04-arm`:

```yaml
jobs:
  deploy:
    runs-on: ubuntu-24.04-arm
```

Otherwise, use `build: { location: 'container' }`, which builds for the server platform from any runner: Docker is available on the runners, but a build for another architecture runs under emulation and takes longer. A module compiled from source on the runner may also require a newer glibc than the server's: `container` builds in an image whose glibc is not newer than the server's.

## Store SSH and host config in secrets

Keep sensitive values out of the repository by reading them from environment variables in `deploy.ts`:

```ts
import { defineConfig } from '@catapultjs/deploy'
import '@catapultjs/deploy/recipes/git'

const ssh = process.env.DEPLOY_SSH
const deployPath = process.env.DEPLOY_PATH
if (!ssh) throw new Error('Missing DEPLOY_SSH')
if (!deployPath) throw new Error('Missing DEPLOY_PATH')

export default defineConfig({
  hosts: [
    {
      name: 'production',
      ssh,
      deployPath,
      branch: process.env.DEPLOY_BRANCH || 'main',
    },
  ],
})
```

Then pass the values from GitHub Actions:

```yaml
- uses: catapultjs/deploy-action@v0.5.0
  with:
    command: deploy
    config: deploy.ts
    private-key: ${{ secrets.DEPLOY_SSH_PRIVATE_KEY }}
    known-hosts: ${{ secrets.DEPLOY_KNOWN_HOSTS }}
  env:
    DEPLOY_SSH: ${{ secrets.DEPLOY_SSH }}
    DEPLOY_PATH: ${{ vars.DEPLOY_PATH }}
    DEPLOY_BRANCH: main
    DEPLOY_USER: ${{ github.actor }}
```

Use GitHub **Secrets** for sensitive values such as the SSH private key, and **Variables** for non-sensitive values such as the deploy path.

When `deploy:log_revision` cannot read `git config user.name` on the runner, it falls back to `DEPLOY_USER` before writing `.catapult/revisions.log`.

## SSH setup

The action prepares `~/.ssh` before running Catapult.

| Input | Required | Description |
| --- | --- | --- |
| `private-key` | Yes | SSH private key added to `ssh-agent` |
| `known-hosts` | Recommended | Content written to `~/.ssh/known_hosts` |
| `ssh-config` | No | Content written to `~/.ssh/config` |
| `insecure-ignore-host-key` | No | Disables strict host key checking when `known-hosts` is not provided |

Example with a custom SSH config:

```yaml
- uses: catapultjs/deploy-action@v0.5.0
  with:
    command: deploy
    private-key: ${{ secrets.DEPLOY_SSH_PRIVATE_KEY }}
    known-hosts: ${{ secrets.DEPLOY_KNOWN_HOSTS }}
    ssh-config: |
      Host github.com
        User git
        IdentityAgent ${{ env.SSH_AUTH_SOCK }}
```

## Main action inputs

| Name | Default | Description |
| --- | --- | --- |
| `command` | `deploy` | Catapult command to run |
| `config` | — | Path to the deploy config file |
| `args` | — | Extra CLI args, one per line |
| `package-manager` | auto-detected | Package manager to use (`npm`, `pnpm`, `yarn`, or `bun`) |
| `version` | `latest` | Version of `@catapultjs/deploy` to execute |
| `working-directory` | `.` | Working directory relative to the repository root |

For the complete input list and updates, see the [deploy-action repository](https://github.com/catapultjs/deploy-action).
