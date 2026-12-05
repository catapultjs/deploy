# Nuxt example

This example shows two deployment strategies for a Nuxt application with Catapult.

## Deploy files

### `deploy.ts`

This file deploys the Nuxt application source code with `rsync`, then runs the Nuxt build on the server with the `nuxt` recipe.

Use this version when the remote server should install dependencies and build the app itself.

### `deploy.static.ts`

This configuration uses the main Nuxt recipe with a local static build. Catapult runs `nuxt generate` and publishes `.output/public/` through rsync.

From the Catapult repository root, run `npm run build` once. In `examples/nuxt`, run `npm install --no-save ../..` and adapt the SSH host and deploy path in `deploy.static.ts`.

```bash
npx cata deploy:setup --config deploy.static.ts
npx cata deploy --config deploy.static.ts
```

Set your web server's document root to the deployment's `current/` directory. See [Static site exports](https://catapultjs.com/guide/build#static-site-exports) for the shared options.
