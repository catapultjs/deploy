---
title: Deploy AdonisJS 7 from Ace with CatapultJS
date: 2026-12-09
author: Jérémy Chaufourier
description: Use @catapultjs/adonisjs to deploy over SSH, check the active release, and roll back from your project's Ace CLI.
---

# Deploy AdonisJS 7 from Ace with CatapultJS

With `@catapultjs/adonisjs`, you can deploy your AdonisJS 7 app over SSH from the same Ace CLI you use to build it and run migrations. The package is an alternative to configuring Catapult's built-in [AdonisJS recipe](/guide/recipes/adonisjs) directly.

From your project directory, with Node.js 24 or later, run:

```bash
node ace add @catapultjs/adonisjs --dev
```

The setup generates `config/deploy.ts` and the command loader in `start/deploy.ts`, then registers the loader in `adonisrc.ts`. Set your SSH host and deployment path in `config/deploy.ts`, then choose how to ship the app. Use `rsync` or `git` to build on the server, `upload` to send a release built in a local container by default, or `compose` to deploy your container stack.

Once your host is initialized and its production environment is configured, deploy and check the active release:

```bash
node ace deploy --host production
node ace status --host production
```

If you need to return to the previous application release, run `node ace rollback --host production`. Database migrations are managed separately.

The [AdonisJS with Ace guide](/guide/adonisjs) walks through the host configuration and first deployment.
