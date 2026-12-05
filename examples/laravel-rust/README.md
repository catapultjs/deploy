<p align="center"><a href="https://laravel.com" target="_blank"><img src="https://raw.githubusercontent.com/laravel/art/master/logo-lockup/5%20SVG/2%20CMYK/1%20Full%20Color/laravel-logolockup-cmyk-red.svg" width="400" alt="Laravel Logo"></a></p>

## About Laravel

Laravel for Rust is a full-stack web framework built for ambitious applications. We believe building software should be a productive, rewarding experience from day one. Laravel gives you everything you need out of the box by handling the foundational pieces of modern web development, such as:

- [Simple, fast routing engine](https://laravel.com/rust/docs/routing).
- Modern frontends in React or Vue with [Inertia](https://laravel.com/rust/docs/inertia).
- Expressive [request validation](https://laravel.com/rust/docs/validation).
- Multiple back-ends for [session](https://laravel.com/rust/docs/session) and [cache](https://laravel.com/rust/docs/cache) storage.
- Expressive, intuitive [database ORM](https://laravel.com/rust/docs/models).
- Database agnostic [schema migrations](https://laravel.com/rust/docs/migrations).
- [Robust background job processing](https://laravel.com/rust/docs/queues).
- [Concurrent task management](https://laravel.com/rust/docs/tasks).
- [Durable, fault-tolerant workflows](https://laravel.com/rust/docs/workflows).
- [Real-time event broadcasting](https://laravel.com/rust/docs/broadcasting).

Laravel is accessible, powerful, and provides tools required for large, robust applications.

## Learning Laravel

Laravel for Rust has extensive and thorough [documentation](https://laravel.com/rust/docs), making it a breeze to get started with the framework. If you're new to Laravel for Rust, start with the [installation guide](https://laravel.com/rust/docs/installation).

## Code of Conduct

In order to ensure that the Laravel community is welcoming to all, please review and abide by the [Code of Conduct](https://laravel.com/docs/contributions#code-of-conduct).

## Security Vulnerabilities

Please review [our security policy](https://github.com/laravel/rust/security/policy) on how to report security vulnerabilities.

## License

Laravel for Rust is open-sourced software licensed under the [MIT license](https://opensource.org/licenses/MIT).

## Deploying with Catapult

This example deploys with [`recipes/laravel_rust`](https://catapultjs.com/guide/recipes/laravel_rust) (experimental).

Run `npm install` in this directory to install Catapult and generate the `package-lock.json` used for frontend builds. Choose one of the configuration files below.

### TypeScript configurations by build location

See [Build configuration](https://catapultjs.com/guide/container-builds) for the shared options.

| File | Build location |
| --- | --- |
| [`deploy.config.remote.ts`](./deploy.config.remote.ts) | On the server after uploading the source with rsync |
| [`deploy.config.local.ts`](./deploy.config.local.ts) | On your workstation or CI runner, with a static binary |
| [`deploy.config.container.ts`](./deploy.config.container.ts) | In a local Docker or Podman build container |

All three configurations run the application with the systemd units in `deploy/`. Replace the placeholder SSH target and adapt the unit files if you change the deployment path or service user. The local configuration targets Linux x64 and uses `musl-gcc` for native crates. Set up the [Rust musl target and C toolchain](https://catapultjs.com/guide/container-builds#rust-musl-setup) first. For ARM64, configure the corresponding musl toolchain.

Use the same file for setup and deploy. Create `shared/.env` on the server after setup with `APP_ENV=production`, `APP_KEY`, `APP_URL`, `DATABASE_URL`, `DB_CONNECTION` and `SERVER_PORT=8000`. The remote configuration builds on the server:

```bash
npx cata deploy:setup --config deploy.config.remote.ts
# Create shared/.env on the server before deploying.
npx cata deploy --config deploy.config.remote.ts
```

### Minimal JSON configuration

[`deploy.config.example.json`](./deploy.config.example.json) uses the default remote build and uploads the source with rsync. Replace the placeholder SSH target, then use `--config deploy.config.example.json` for both setup and deploy. Manage the application process separately or use one of the TypeScript configurations for systemd integration.

To deploy the application as a container image instead, use `Containerfile` with `npx cata deploy --config deploy.container.ts` ([guide](https://catapultjs.com/guide/laravel-containers)).
