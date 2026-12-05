# Astro example

Use `deploy.static.js` to build the static site locally with the main Astro recipe and publish `dist/`.

From the Catapult repository root, run `npm run build` once. In `examples/astro`, run `npm install --no-save ../..` and adapt the SSH host and deploy path in `deploy.static.js`. Then run:

```bash
npx cata deploy:setup --config deploy.static.js
npx cata deploy --config deploy.static.js
```

Set your web server's document root to the deployment's `current/` directory. See [Static site exports](https://catapultjs.com/guide/build#static-site-exports) for the shared options.
