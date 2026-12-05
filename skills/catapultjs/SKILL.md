---
name: catapultjs
description: Work with Catapult (@catapultjs/deploy), the SSH deployment tool for Node.js. Use when creating or updating TypeScript, JavaScript or JSON deploy configs, writing recipes or deployment tasks, customizing the deploy pipeline, scripting deployments with the programmatic API (Catapult class), or upgrading Catapult and its bundled skill.
metadata:
  version: '2026-12-05.11'
---

# Catapult (@catapultjs/deploy)

Capistrano-style SSH deployment for Node.js: versioned releases under `releases/`, an atomic `current` symlink, shared directories, a composable task pipeline, automatic rollback. The CLI is `cata`. Docs: https://catapultjs.com

## Critical rule

`deploy:update_code` uploads `source_path` over SSH (core upload) by default. Import `recipes/git` or `recipes/rsync`, or list `git`/`rsync` under JSON `recipes`, only when you want to replace that delivery behavior. Do not combine delivery providers such as `git` and `rsync` unless the user explicitly defines the pipeline.

## References

Read the file matching the task before writing code:

| Task                                                                                                                                                                                                                                     | Read                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Create or update a deploy config: choose TS/JS or JSON, configure hosts and recipes, add tasks, store values, healthchecks or pipeline controls                                                                                          | [references/config.md](references/config.md)                 |
| Write or modify a recipe or deployment task: task DSL, `onSetup`/`onStatus`/rollback hooks, `sshPipe`, store options, `TaskRegistry`                                                                                                     | [references/recipe.md](references/recipe.md)                 |
| Use an official recipe (git, rsync, nextjs, nuxt, astro, tanstack, nestjs, adonisjs, vitepress, directus, pm2, redis, caddy, systemd, compose, container, quadlet, laravel_go, laravel_rust): tasks added, store keys, monorepo patterns | [references/recipes.md](references/recipes.md)               |
| Script deployments from Node.js (scripts, CI, bots, dashboards) with the `Catapult` class                                                                                                                                                | [references/api.md](references/api.md)                       |
| Set up a GitHub Actions workflow with `catapultjs/deploy-action`: inputs, SSH secrets, env vars                                                                                                                                          | [references/github-actions.md](references/github-actions.md) |
| Use the `cata` CLI: deploy, rollback, task, status, run, ssh, list commands and their options                                                                                                                                            | [references/cli.md](references/cli.md)                       |
| Upgrade Catapult or refresh its agent skill, review release changes, and migrate a deployment config                                                                                                                                     | [references/update.md](references/update.md)                 |

When a change spans several areas (e.g. a config plus a custom recipe), read every matching reference.

## Interactive config workflow

When the user asks to create, initialize, or configure a Catapult deployment and the required facts are not already present in the repo or prompt, ask focused questions before writing the config.

Do not invent production values. At minimum, determine:

- app stack/recipe (`nextjs`, `nextjs_local`, `nextjs_static`, `nuxt`, `astro`, `nestjs`, `tanstack`, `adonisjs`, etc.)
- config format: strict declarative JSON, or TypeScript/JavaScript when executable behavior is required
- code delivery mode (default core upload of `source_path`, `git`, `rsync`, local-build/static recipe, or custom)
- host name, SSH target, deploy path, and branch if using `git`
- process manager (`pm2` or none) and whether an `ecosystem.config.cjs` should be created
- `.env`/shared paths and optional healthcheck URL

Prefer one compact question group over a long interview. If the project files already answer some items, state the inferred values and ask only for the missing or ambiguous ones. After the user answers, generate the config and include the setup/deploy commands.

Use `deploy.config.json` for data-only deployments with built-in recipes, serializable store values, declarative task steps and direct `pipeline`, `remove`, `before`, and `after` controls. Include `"$schema": "https://catapultjs.com/schema/deploy.schema.json"` and `"version": 1`. Static `hosts[].bin` overrides are supported. Use `cata config:validate` to validate a config explicitly in CI or before deployment; add `--json` for machine-readable output. Use TypeScript or JavaScript for callbacks/hooks, external recipes, dynamic `bin()` calls inside custom tasks, conditional pipeline changes or arbitrary task code.

## Skill versioning

`metadata.version` is the version of this entire skill, including its references. It uses `YYYY-MM-DD.N`: the UTC date of the update and a positive revision number starting at `1`. It is independent of the npm package version.

When editing this skill or any bundled reference, update the version once for the completed change set. On a later date, use that date with revision `1`; for another change set on the same date, increment `N`. Never decrease the version. Reading or applying the skill does not change its version. Keep the value quoted in YAML and maintain it only in this frontmatter.
