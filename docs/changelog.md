---
description: Catapult changelog — release history and notable changes.
---

# Changelog

## 0.18.0

- Added `onBeforeRollback()` and `onRollback()` hooks so recipes can refuse an unusable rollback target before `current` is switched, and restart their own services after it. Both run for manual and automatic rollbacks, before the healthcheck
- Added `recipes/compose` (experimental) to deploy a Compose stack with Docker or Podman. The image is built locally once for all hosts, streamed over SSH without registry, and pinned per release through a generated `compose.catapult.yml` override. Supports migrations before publication, readiness checks after `up` (including crash loops hidden by restart policies), automatic and manual rollback to the exact images of a release, and scoped image cleanup on the server and locally. Available in JSON configurations as `"compose"`
- Added `recipes/container` (experimental) to run containers from one image with Docker or Podman, without Compose. Services share a project network, take their secrets from env files, and are recreated on each deployment after an optional migration in a one-off container. Services accept an init process, a healthcheck defined in the configuration, CPU and memory limits, extra networks and raw engine options. The manifest records how containers start, without environment values, so a rollback recreates the exact containers of a release. Available in JSON configurations as `"container"`
- Added `recipes/quadlet` (experimental) to run the release image as systemd services with Podman Quadlet. The Quadlet files of the project are rendered per release with placeholders such as `{{image}}`, validated with the Quadlet generator before the build, and installed rootless or rootful. Only changed units are restarted, removed units are uninstalled, and readiness detects failed units and crash loops. Rollback reinstalls the exact units of a release. Available in JSON configurations as `"quadlet"`
- Added `container_transfer: 'registry'` to the container recipes: the release image is pushed once and pulled by digest on each server, with credentials read from local environment variables and a temporary auth file on the servers. A rollback pulls the image again when it is gone
- Added `container_build.location: 'remote'` to the container recipes: the build context is synchronized with rsync and each server builds the release image natively, without transfer
- Added a warning when Podman would keep a stale build argument value from its layer cache (an `ENV` or `LABEL` using the argument before any `RUN`)
- Added `blue_green` to the services of `recipes/container`: zero downtime deployments behind Caddy. The new release starts on the idle port, is checked, then Caddy switches to it and the previous container is drained and stopped after the healthcheck. A failed deployment points Caddy back to the previous container without restarting it
- Fixed the readiness of Podman containers in the `initialized` state, reported between two starts, which failed the deployment
- Added `recipes/laravel_go` (experimental) to deploy Laravel Go applications as a binary built on the server, cross-compiled locally, or in a local container for the server platform. Assets are built once locally (or in the release), the binary is delivered with `public/`, and migrations run before publication on every host or a single one. No process manager is imposed: add `systemd:restart`. Available in JSON configurations as `"laravel_go"`
- Added `recipes/laravel_rust` (experimental) to deploy Laravel Rust applications the same way, built on the server or in a local container, with `resources/views/` delivered next to the binary. Available in JSON configurations as `"laravel_rust"`
- Added `build.location` to `recipes/nextjs` and `recipes/adonisjs`: `remote` (default, unchanged), `local` (the behavior of the `_local` recipes) or `container`, which builds in a `node:<major>-bookworm` image of the server platform and Node.js version so native modules (`sharp`, `bcrypt`) run on the server. A local or container build of AdonisJS installs the production dependencies before the upload: the server no longer runs the package manager. Both recipes check the Node.js version of the server against the `engines.node` requirements of the project and of the framework before building
- Added `pmCommands(manager, binary?)`, which returns the install, production install and exec commands of a package manager without reading the configuration, for commands run in a container. Documented `pmExec()`
- Added the `env` option to `local()`, to add variables to the environment of a local command. `recipes/nextjs` and `recipes/adonisjs` pass `build.env` to the install and the build in every location, not only in a container
- Deprecated `nextjs_upload_archive`: the core upload already sends the standalone output as one compressed stream. The option is ignored with a warning and will be removed in a future version
- Deprecated `recipes/nextjs_local` and `recipes/adonisjs_local`: they keep working with their pipeline as aliases of `recipes/nextjs` and `recipes/adonisjs` with `build: { location: 'local' }`, and print a warning. `adonisjs_local` still installs the production dependencies on the server
- Changed `upload()` to send directories as one compressed tar stream over SSH instead of `scp -r`: 2 to 3 times faster on a local network for `node_modules`, more over latency, and symbolic links such as `node_modules/.bin` are kept instead of being copied as files. Files still go through SCP. This applies to the default `deploy:update_code` and to every recipe that uploads a build output. `tar` is now needed on both machines; on Windows, the `tar.exe` shipped with the system is used
- Changed every command to report failures with the error message only, as `cata deploy` does, instead of a stack trace. Set `CATAPULT_DEBUG=1` or use `-vvv` to print the stack
- Changed the `deploy failed` and `auto rollback failed` messages to show the error output of a failed remote command instead of the command itself
- Fixed `cata deploy` reporting task failures (healthcheck, readiness) as SSH connection failures, and repeating the host name in error messages
- Added `sshPipe()` to `@catapultjs/deploy/utils` to stream local data into the stdin of a remote command without buffering, with source and remote errors propagated
- Made local container builds work with SELinux-enforcing Podman hosts by relabeling the project mount. Build logs show individual commands and warn when the target architecture requires emulation
- Added persistent build containers and the `container()` task helper for Next.js, AdonisJS, Laravel Go and Laravel Rust. Custom tasks, including declarative JSON `container` steps, can generate files or package artifacts in the same container as the build
- Fixed Next.js and AdonisJS build caches to rebuild for each deployment and keep artifacts for different Node.js images separate. Node.js version checks now use standard semver range handling
- Fixed rejected pipeline task placements so they leave the existing task order intact
- Improved rollback errors to report when `current` already points to the restored release but a restart, rollback hook or healthcheck failed
- Removed the Laravel Go and Laravel Rust store options `laravel_assets` and `laravel_migrate`. Remove `laravel:assets` or `laravel:migrate` from the pipeline to skip those steps. Use a custom task for migrations on a single host

> Released at 2026-12-04

## 0.17.0

- Fixed automatic rollback to restore the release active before publication, instead of selecting a potentially incomplete release directory. SSH errors while reading the current release now stop deployment before publication
- Fixed PM2 rollback to reload processes from the restored release and persist them when `pm2:save` is part of the pipeline
- Added a `previous` symlink for manual rollback without a target. Rollback validates that the target exists, rejects the current release, and removes the consumed `previous` reference
- Fixed concurrent deployment locking with exclusive lock creation. The programmatic `Catapult.rollback()` API now acquires and releases the same lock as the CLI
- Moved `deploy:unlock` after `deploy:cleanup` in the default pipeline. Failures after an explicit unlock no longer trigger rollback or remove another deployment's lock
- Fixed release cleanup to preserve the targets of `current` and `previous`, even when they fall outside the newest `keepReleases` directories

> **Upgrade notes:** Existing installations without a `previous` symlink must use `cata rollback --interactive` until the next publication records the previous release. After a rollback, another rollback requires an explicit target until a new publication. Custom pipelines should place `deploy:unlock` after cleanup. Protected releases can make the total retained exceed `keepReleases`.

> Released at 2026-11-06

## 0.16.1

- Added optional `nextjs_upload_archive` support to `recipes/nextjs_local`: compress the standalone output into a single `.tar.gz`, upload it via SCP, and extract it on the server. Recursive SCP remains the default
- Temporary archives are cleaned up locally and remotely, including after upload or extraction failures. Archive transfer requires `tar` with gzip support on both machines

> Released at 2026-10-25

## 0.16.0

- Added `recipes/nextjs_local` to build a Next.js standalone server locally and upload its runtime dependencies and static assets via SCP, without installing dependencies or building on the server. Supports custom output paths and nested monorepo servers
- Added multi-service systemd management through `systemd_services`, while preserving the existing `systemd_service` option
- Added `systemd:install` with `systemd_unit_files` to upload, install, and enable local service units, plus explicit start, stop, enable, disable, daemon-reload, and activity-check tasks
- Systemd restart now verifies that every configured service is active. Manual and automatic rollbacks restart services before the healthcheck when `systemd:restart` is in the deployment pipeline
- Added JSON configuration support, documentation, and bundled skill guidance for the new recipe and systemd options

> Released at 2026-10-25

## 0.15.0

- Removed `caddy_reload_after_publish`. Use `after('deploy:publish', 'caddy:reload')` in JavaScript/TypeScript configs, or `"after": { "deploy:publish": "caddy:reload" }` in JSON configs

## 0.14.0

- Added a per-host `identityFile` SSH option to point at a private key file (`ssh -i`) in the object `ssh` form; it implies `IdentitiesOnly=yes` so only that key is used, with no fallback to agent identities or default `~/.ssh/id_*` files. String `ssh` aliases keep using `~/.ssh/config`
- Added a per-host `multiplexing` option to toggle SSH connection multiplexing (`ControlMaster`/`ControlPath`), auto-detected when unset — disabled on Windows, where native OpenSSH has no control-socket support, and enabled elsewhere; fixes the `getsockname failed: Not a socket` failure on Windows
- Documented Windows usage: `recipes/rsync` requires an `rsync` binary (WSL, Git Bash or MSYS2), and `identityFile` paths should use forward slashes or `~` to avoid backslash escaping
- Fixed SSH connection/auth failures (exit `255`) being misreported as "Catapult is not initialized on this server" — `status`, `deploy` and the programmatic API now surface the real SSH error instead
- Fixed `ssh` printing a full `ExecaError` stack trace on connection failure — it now shows only ssh's own output plus a concise message and propagates the real exit code

> Released at 2026-07-28

## 0.13.0

- Added `config:validate` to validate deploy configuration files without running deployment tasks
- Added strict JSON configuration support with runtime schema validation, built-in recipe loading, declarative tasks, direct `pipeline`, `remove`, `before`, and `after` controls, and `deploy.config.json` / `deploy.json` auto-detection
- Fixed the recipe documentation to use dynamic imports for store-dependent pipeline wiring, such as enabling `caddy_reload_after_publish` before loading the Caddy recipe in the VitePress example

> Released at 2026-07-16

## 0.12.0

- Added `recipes/caddy` for validating, formatting, reloading, showing, and uploading Caddy configuration, with optional reloads after `deploy:publish`
- Added `recipes/systemd` for generic `systemctl` and `journalctl` service tasks
- Changed `init` to generate `deploy.config.ts` / `deploy.config.js` by default instead of `deploy.ts` / `deploy.js`
- Updated the VitePress example with a Caddyfile and `recipes/caddy` configuration
- Added docs site favicon and touch icon assets

> Released at 2026-06-29

## 0.11.0

- Added `recipes/nestjs` — wires the standard `deploy:install` and `deploy:build` tasks for NestJS apps built on the remote server, with `.env` shared by default
- Added `recipes/tanstack` — wires the standard remote install/build pipeline for TanStack Start apps, with `.env` shared by default
- Added `recipes/nextjs` — builds Next.js on the remote server and prepares standalone output by symlinking `public` and `.next/static` into `.next/standalone/` when present
- Added `recipes/nextjs_static` — runs `next build` locally for static export deployments and sets `source_path` to `./out/.`
- Added `recipes/nuxt_static` — runs `nuxt generate` locally and sets `source_path` to `./.output/public/.`
- Added `recipes/astro_static` — replaces the previous local-build Astro recipe for static sites, running `astro build --mode <astro_mode>` locally and deploying `./dist/.`
- Refactored `recipes/astro` into a remote-build recipe for standalone Astro server apps; static Astro deployments should now use `recipes/astro_static`
- Fixed `recipes/pm2` display tasks — `pm2:logs` and `pm2:show` now read `ecosystem.config.cjs` from the current remote release instead of the local working directory
- Static local-build recipes now rely on the built-in SCP-based `deploy:update_code` by default; `recipes/rsync` remains optional when rsync transfers are preferred
- Recipe docs and the bundled `catapultjs` agent skill reference now cover the new NestJS, TanStack Start, Next.js, Nuxt static, Astro standalone, and Astro static recipes, including PM2 runtime examples and upstream hosting/output references

> Released at 2026-06-20

## 0.10.0

- Added programmatic API — `new Catapult(config)` from `@catapultjs/deploy` exposes `deploy()`, `rollback()`, `setup()`, `status()`, `task()`, `listReleases()`, `listRevisions()`, `listTasks()` and `pipeline()`, with `task:start` / `task:done` / `task:error` / `host:done` events; `task()` captures and returns the logger output of display tasks like `pm2:logs`
- `runTask()` now accepts an optional `logger` — task `logger` output can be redirected, e.g. captured in memory
- The npm package now ships a `catapultjs` agent skill with progressive references (config, recipe, programmatic API) — copy `skills/catapultjs` into `.claude/skills/` to get assisted Catapult work in Claude Code
- `deployHost()`, `rollbackHost()`, `initializeHost()`, `isHostSetup()`, `getCurrentRelease()`, `getReleaseNames()`, `getRevisions()` and `collectHostStatus()` are now exported from the main entry point

> Released at 2026-06-15

## 0.9.0

- Added `--json` flag to `status`, `pipeline`, `version`, `list:releases`, `list:revisions` and `list:tasks` — outputs the result as JSON for scripting and CI usage
- `status --json` now runs against all configured hosts without prompting for a selection
- `onStatus` hooks can now return an object — entries are printed as aligned key/value lines in text mode and merged into the host entry of `status --json`; output logged via the `logger` argument is omitted in JSON mode
- `recipes/pm2` now reports the pm2 version through the new `onStatus` data contract — included in `status --json`
- Docs: the API reference page now lists every function in the "On this page" sidebar

> Released at 2026-06-11

## 0.8.0

- Added `recipes/adonisjs_local` — builds the AdonisJS app locally, uploads the artifact, then installs production dependencies on the server
- `init` now accepts `--skip-install` — creates the deploy config without installing `@catapultjs/deploy`
- Commands that require an initialized server now detect missing setup and guide you to run `deploy:setup`
- `deploy` now prompts to run `deploy:setup` automatically when the target host is not initialized
- `deploy:setup` now has a `setup` alias

> Released at 2026-06-05

## 0.7.0

- `deploy:log_revision` now falls back to `DEPLOY_USER` when `git config user.name` is unavailable on the machine running Catapult
- Config auto-detection now also supports `deploy.config.ts` and `deploy.config.js`
- Default pipeline tasks have been split into dedicated files under `recipes/deploy/*.ts`
- The default pipeline is now registered from `recipes/common.ts` and loaded automatically from `defineConfig()`

> Released at 2026-06-01

## 0.6.0

- `Strategy` removed
- Added `recipes/astro` — runs `astro build` locally, then uploads the generated artifacts to the new release
- Added `recipes/vitepress` — runs `vitepress build` locally, then uploads the generated static files to the new release
- Added `recipes/nuxt` — exposes `deploy:build` for `nuxt build` and a manual `nuxt:generate` task
- Added `recipes/directus` — exposes Directus database migration and schema snapshot tasks
- Added `recipes/redis` — exposes `redis:db:flush` for one or many configured DBs, plus `redis:db:flush_all` for `FLUSHALL`
- `recipes/git` now clones or resets directly into `releases/<release>` while keeping a bare mirror in `.catapult/repo`
- `recipes/rsync` now always syncs the contents of the configured source directory into the release, normalises the trailing slash automatically, and keeps `--delete`
- `recipes/adonisjs` now wires the built-in `deploy:install` and `deploy:build` tasks, with migrations exposed as `ace:*` tasks
- Pipeline insertion now deduplicates tasks — if a task is added again with `before()` or `after()`, the previous occurrence is removed and the last position wins
- Added `--config` / `-c` global flag — points to an alternative deploy config file (default: `deploy.ts`)

> Released at 2026-05-11

## 0.5.0

- `rollback` command now accepts `--interactive` / `-i` flag — lists available releases and prompts for selection, with the current release marked and disabled
- `--host` flag now has a `-H` short alias — available on all commands
- `--branch` flag on `deploy` now has a `-b` short alias
- Added `local(command, options?)` to the task DSL — executes a shell command on the local machine, with optional `cwd`; flushes queued SSH commands first
- Fixed `upload()` and `download()` not interpolating template variables (e.g. `{{release_path}}`) in `remotePath`

> Released at _2026-04-24_

## 0.4.0

- Added `Verbose.TRACE` level (`2`) between `NORMAL` and `DEBUG` — `NORMAL` now only shows task progress, `TRACE` shows SSH commands, `DEBUG` streams stdout; existing indices shifted (`DEBUG` is now `3`)
- `Verbose.SILENT` (`0`) no longer displays anything — task progress previously shown at `SILENT` is now gated at `NORMAL`
- CLI flags extended: `-vvv` sets `Verbose.DEBUG` (level 3); `-v` → `NORMAL`, `-vv` → `TRACE`
- `isVerbose()` signature changed: now takes a `Verbose` level and returns `boolean` — e.g. `isVerbose(Verbose.TRACE)`
- Added `upload(localPath, remotePath)` and `download(remotePath, localPath)` to the task DSL — transfer files via SCP, reusing the SSH multiplexing socket
- `upload()` and `download()` now resolve relative `remotePath` values against `host.deployPath`

> Released at _2026-04-23_

## 0.3.0

- Added `list:revisions` command — displays the last 10 deployments from `.catapult/revisions.log` in a table (release, branch, commit, author, date)
- `ssh` command now opens the session directly in `deployPath` instead of the home directory
- Removed `--ansi` global flag — it only affected Ace's UI components, not the deploy logger, so it was misleading
- Added `Verbose` enum (`Verbose.SILENT`, `Verbose.NORMAL`, `Verbose.DEBUG`) — replaces the raw `0 | 1 | 2` type for the `verbose` config option; available via `@catapultjs/deploy/enums`
- Added `@catapultjs/deploy/enums` export — exposes `Strategy`, `PackageManager` and `Verbose`

> Released at _2026-04-17_

## 0.2.0

- Added `catapult/types` export — types can now be imported directly from `catapult/types`
- `recipes/adonisjs`: `adonisjs:migrate` now runs before `deploy:publish` regardless of the active strategy — replaces the previous `hasTask` conditional that placed it after `deploy:build:copy` or `adonisjs:build`
- Fixed: `adonisjs:migrate` now passes `--force` to `ace migration:run`, which is required in non-interactive deployment environments
- Fixed: default `strategy` was incorrectly falling back to `Strategy.BUILD` instead of `Strategy.DIRECT` when not set in `defineConfig`

> Released at _2026-04-15_

## 0.1.0

- Added `Strategy` enum (`Strategy.BUILD` | `Strategy.DIRECT`) — controls where install/build tasks run before being copied to the release
- Added `strategy` option to `defineConfig` (default: `Strategy.DIRECT`) — when set to `Strategy.BUILD`, two new tasks are inserted into the pipeline: `deploy:build:shared` (symlinks shared paths into the build directory) and `deploy:build:copy` (copies build output into the release)
  ::: v-pre
- Added `{{builder_path}}` template variable — resolves to `{deployPath}/.catapult/builder`
  :::
- Added `git:update` task in `recipes/git` — maintains a cached bare mirror of the repository on the server; `deploy:update_code` now clones from this local mirror instead of the remote
- `TaskContext`: replaced `deployCtx` with two top-level fields — `config` (the resolved config object) and `release` (the release name string)
- `deploy:log_revision` now writes structured JSON to `.catapult/revisions.log` instead of a plain text line in `revisions.log`
- `cata status` now displays the last deployment revision (branch, commit, author, date) when available
- Renamed CLI command `list:pipeline` → `pipeline`
- Server paths reorganised under `.catapult/` — `deploy.lock` is now at `.catapult/deploy.lock`, and new paths `repo` (`.catapult/repo`) and `builder` (`.catapult/builder`) are exposed on `TaskContext.paths`
- `paths.cataConfig` added — resolves to `{deployPath}/.catapult`
- Added `has(key)` to the store — returns `true` if the key is set
- `recipes/pm2`: removed `pm2:ecosystem` task — `ecosystem.config.cjs` is now read directly from the release path; renamed `pm2:start` → `pm2:startOrReload` (starts or reloads); added a new `pm2:start` task that only starts processes
- `recipes/nodejs`, `recipes/bun`: tasks now operate on `{{builder_path}}` when `strategy` is `Build`; pipeline positions updated (`nodejs:install`/`bun:install` after `deploy:update_code`, build task after `deploy:build:shared`)
- `recipes/adonisjs`: tasks are now strategy-aware; `adonisjs:migrate` is inserted after `deploy:build:copy` when using the Build strategy

> Released at _2026-04-15_

## 0.0.6

- Added `run` command — executes a shell command on one or more hosts via SSH (`npx cata run "pm2 list"`)
- Added `desc(description)` function — sets a description for the next `task()` call, displayed in `cata list:tasks`
- Added `afterFailure` hook — called when a deployment fails, receives `{ hosts, error }`
- `packageManager` is now auto-detected from lock files (`bun.lock`, `pnpm-lock.yaml`, `yarn.lock`, `package-lock.json`) if not set in `defineConfig`
- `recipes/pm2`: added `pm2:delete` task — deletes all processes from PM2

> Released at _2026-04-11_

## 0.0.5

- Added `recipes/nodejs` — registers `nodejs:install`, `nodejs:install:production`, `nodejs:build` and `nodejs:test` tasks, inserted automatically after `deploy:shared`
- Added `recipes/bun` — same tasks prefixed with `bun:`, for Bun-based projects
- `packageManager` is now a `defineConfig` option (`'npm' | 'pnpm' | 'yarn' | 'bun'`, default `'npm'`) instead of a store key — `pm()`, `pmInstall()` and `pmInstallProd()` read from config
- `pmInstall()` and `pmInstallProd()` now handle `bun` (`bun install --frozen-lockfile`, `bun install --production`)
- `healthcheckUrl`, `healthcheckRetries` and `healthcheckDelayMs` replaced by a `healthcheck` object on each `Host` (`{ url?, retries?, delayMs? }`) — allows per-host healthcheck configuration
- `keepReleases` is now optional in `defineConfig` (default: `5`)

> Released at _2026-04-10_

## 0.0.4

- `defineConfig` now returns a function and must be used as `export default defineConfig({...})` — the CLI calls it explicitly, giving full control over execution order
- Added a `logger` instance to `TaskContext`, `onStatus()` and `onSetup()` callbacks — no more direct imports needed inside tasks and recipes
- `ssh()` now accepts a `{ color: true }` option that prepends `export FORCE_COLOR=1` to the remote command, enabling colored output from tools like PM2
- `recipes/pm2`: added `pm2:show` task — displays detailed PM2 process info for each app defined in `ecosystem.config.cjs`
- `recipes/pm2`: `pm2:logs` and `pm2:list` now use `{ color: true }` for colored terminal output
- `task` command now accepts `-v` / `-vv` verbose flags (consistent with `deploy`)
- Fixed: `deploy:unlock` is no longer called when `deploy:lock` itself fails — a lock held by another deployment is no longer removed on error

> Released at _2026-04-09_

## 0.0.3

- `verbose` config option changed from `boolean` to `0 | 1 | 2`: level `1` prints SSH commands, level `2` also streams stdout
- Added `--verbose` / `-v` and `-vv` CLI flags on the `deploy` command to override the config verbosity at runtime
- `recipes/pm2`: added `pm2:ecosystem` task — symlinks `ecosystem.config.cjs` from the release into the base deploy path so PM2 always references a stable path
- `recipes/pm2`: `pm2:start` and `pm2:save` refactored to use `cd()`/`run()` DSL
- `deploy:shared`: leading slashes are now stripped from `shared_dirs` and `shared_files` entries to prevent double slashes in paths

> Released at _2026-04-08_

## 0.0.2

- `deploy:healthcheck` is now automatically removed from the pipeline when no host defines a `healthcheckUrl`
- Added `detectPackageManager` — the `cata init` and `cata status` commands now auto-detect the package manager from lock files
- Internal refactoring: task runner and store split into dedicated classes
- Added unit tests

> Released at _2026-04-05_

## 0.0.1

Initial release.

- SSH deployment pipeline with `deploy:lock`, `deploy:release`, `deploy:update_code`, `deploy:shared`, `deploy:publish`, `deploy:log_revision`, `deploy:healthcheck`, `deploy:unlock`, `deploy:cleanup`
- Built-in recipes: `git`, `rsync`, `adonisjs`, `pm2`
- Commands: `deploy`, `deploy:setup`, `rollback`, `status`, `task`, `ssh`, `list:pipeline`, `list:tasks`, `list:releases`, `init`, `version`
- `before()`, `after()`, `remove()`, `setPipeline()` for pipeline customisation
- `set()` / `get()` store for recipe configuration
- `pm()`, `pmInstall()`, `pmInstallProd()` package manager helpers
- `onSetup()` and `onStatus()` lifecycle hooks
- Automatic rollback on deployment failure
- Multi-server support with host selection prompt
- `--host` and `--branch` CLI flags

> Released at _2026-04-03_
