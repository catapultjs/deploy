# Update Catapult and its agent skill

## Identify the installed versions

- Find the Catapult executable that actually runs the deployment. Check the project dependency and lockfile, a global CLI, and any CI workflow that installs its own version. Run `npx cata version` from a project with Catapult installed or `cata version` for the global CLI.
- Choose a target release and read the upgrade notes for every version crossed. Check the target's Node.js and recipe prerequisites. [Catapult changelog](https://catapultjs.com/changelog)
- Find the installed skill's source and scope. Compare its `SKILL.md` frontmatter `metadata.version` with that source. Compare the UTC date first and the revision number second. Skill versions and npm package versions advance independently.

## Upgrade the package

- For a project dependency, use the project's package manager. Preserve the existing dependency section and version policy, and update the lockfile. With npm, `npm install -D @catapultjs/deploy@<version>` upgrades a dev dependency.
- For a globally installed npm CLI, use `npm install -g @catapultjs/deploy@<version>`. Keep the dependency in the project when the deploy config imports Catapult from TypeScript or JavaScript.
- For CI, update the version pin where the CLI is installed. With `catapultjs/deploy-action`, check the `version` input for the Catapult package and the action's own version separately. See [GitHub Actions](github-actions.md).

## Refresh the skill

- If installed with the `skills` CLI, run `npx skills update catapultjs -p` from the project for a project install or `npx skills update catapultjs -g` for a global install. If installing for the first time, use `npx skills add catapultjs/deploy --skill catapultjs` in the intended scope. [Skills CLI commands](https://github.com/vercel-labs/skills/blob/main/docs/commands.md)
- If managed through `npx skills sync` from the npm dependency, a linked skill follows the installed package. Run sync again for a copy created with `--copy`.
- If copied manually from npm, refresh the entire `catapultjs` directory from `node_modules/@catapultjs/deploy/skills/catapultjs` into the existing agent skill directory. Include `SKILL.md` and every reference. Review any local customizations before replacing the copy.
- The GitHub source can be ahead of the installed package. If the upgrade must use documentation matched to a specific npm release, use the skill bundled with that release. Confirm the installed frontmatter version and review any skill lockfile change.

## Migrate the deployment config

See [Build configuration](https://catapultjs.com/guide/build) for the shared `build` options.

Apply the notes for the versions actually crossed and the recipes in use.

| Release | Affected config                                 | Migration                                                                                                                                                                                                                                                                                                           |
| ------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0.19.0  | Astro, Next.js and Nuxt static sites            | Replace the deprecated `astro_static`, `nextjs_static` or `nuxt_static` recipe with its main recipe and set `build: { location: 'local', static: true }`. Remove the Git transfer recipe. Catapult builds before the lock and uploads the generated artifact. Keep `output: 'export'` in the Next.js configuration. |
| 0.19.0  | Astro and Nuxt build location                   | Use `remote` for server builds. `local` requires `static: true`, and `container` is unsupported.                                                                                                                                                                                                                    |
| 0.19.0  | Laravel Go and Rust static linking              | Set `build.static: true` to require a static executable in any build location. Go disables cgo. Rust requires the musl target and, when crates compile C, the musl C toolchain and development libraries in the build environment. Omitting `build.static` preserves the recipe's defaults.                         |
| 0.19.0  | Laravel Go and Rust executable name             | If you set `build.binary`, point the process manager at the new release filename. For Rust, `laravel_rust_bin` still selects the Cargo binary that Catapult copies.                                                                                                                                                 |
| 0.18.0  | `nextjs_local`, `adonisjs_local`                | Switch to `nextjs` or `adonisjs` and set `build.location: 'local'`. With the main AdonisJS recipe, `local` and `container` install production dependencies before upload. The deprecated `adonisjs_local` recipe still installs them on the server.                                                                 |
| 0.18.0  | Directory uploads and `nextjs_upload_archive`   | Ensure gzip-capable `tar` is available on both machines. Core directory uploads stream a compressed archive over SSH. Remove `nextjs_upload_archive`, which is deprecated and ignored.                                                                                                                              |
| 0.18.0  | HTTP healthchecks                               | Set host-level `healthcheck.retries` explicitly when an application needs multiple attempts. The default is one total attempt.                                                                                                                                                                                      |
| 0.18.0  | Laravel Go and Rust asset and migration options | Remove `laravel_assets` and `laravel_migrate`. To skip their steps, remove `laravel:assets` or `laravel:migrate` using the JSON `remove` list or TypeScript `remove()`. Use a custom task to run migrations on a single host.                                                                                       |
| 0.17.0  | Rollback and custom pipelines                   | Keep `deploy:unlock` after cleanup. Existing deployments without a recorded `previous` symlink use `cata rollback --interactive` until the next publication records it.                                                                                                                                             |

After updating, run `npx cata version`, `npx cata config:validate` and `npx cata pipeline` from the project. Use `cata` for a global install and `--config <path>` if needed. Review the dependency, config and lockfile diffs, and compare the resulting task order with the old pipeline before deploying.
