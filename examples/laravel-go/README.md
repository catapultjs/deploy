<p align="center"><a href="https://laravel.com" target="_blank"><img src="https://raw.githubusercontent.com/laravel/art/master/logo-lockup/5%20SVG/2%20CMYK/1%20Full%20Color/laravel-logolockup-cmyk-red.svg" width="400" alt="Laravel Logo"></a></p>

## About Laravel

Laravel for Go is a full-stack web framework built for ambitious applications. We believe building software should be a productive, rewarding experience from day one. Laravel gives you everything you need out of the box by handling the foundational pieces of modern web development, such as:

- [Simple, fast routing engine](https://laravel.com/go/docs/routing).
- Expressive [request validation](https://laravel.com/go/docs/validation).
- Multiple back-ends for [session](https://laravel.com/go/docs/session) and [cache](https://laravel.com/go/docs/cache) storage.
- Expressive, intuitive [database ORM](https://laravel.com/go/docs/models).
- Database agnostic [schema migrations](https://laravel.com/go/docs/migrations).
- [Robust background job processing](https://laravel.com/go/docs/queues).
- [Concurrent task management](https://laravel.com/go/docs/tasks).
- [Durable, fault-tolerant workflows](https://laravel.com/go/docs/workflows).
- [Real-time event broadcasting](https://laravel.com/go/docs/broadcasting).
- Modern full-stack frontend integration with [Inertia](https://laravel.com/go/docs/inertia).

Laravel is accessible, powerful, and provides tools required for large, robust applications.

## Learning Laravel

Laravel for Go has extensive and thorough [documentation](https://laravel.com/go/docs), making it a breeze to get started with the framework. If you're new to Laravel for Go, start with the [installation guide](https://laravel.com/go/docs/installation).

## Code of Conduct

In order to ensure that the Laravel community is welcoming to all, please review and abide by the [Code of Conduct](https://laravel.com/docs/contributions#code-of-conduct).

## Security Vulnerabilities

If you discover a security vulnerability within Laravel, please send an e-mail to Taylor Otwell via [taylor@laravel.com](mailto:taylor@laravel.com). All security vulnerabilities will be promptly addressed.

## License

Laravel for Go is open-sourced software licensed under the [MIT license](https://opensource.org/licenses/MIT).

## Deploying with Catapult

This example deploys with [`recipes/laravel_go`](https://catapultjs.com/guide/recipes/laravel_go) (experimental).

Run `npm install` in this directory to install Catapult and generate the `package-lock.json` used for frontend builds. Choose one of the configuration files below.

### TypeScript configurations by build location

See [Build configuration](https://catapultjs.com/guide/container-builds) for the shared options.

| File | Build location |
| --- | --- |
| [`deploy.config.remote.ts`](./deploy.config.remote.ts) | On the server after uploading the source with rsync |
| [`deploy.config.local.ts`](./deploy.config.local.ts) | On your workstation or CI runner, with a static binary |
| [`deploy.config.container.ts`](./deploy.config.container.ts) | In a local Docker or Podman build container |

All three configurations run the application with the systemd units in `deploy/`. Replace the placeholder SSH target and adapt the unit files if you change the deployment path or service user. The local configuration needs Go on the build machine.

Use the same file for setup and deploy. Create `shared/.env` on the server after setup with `APP_ENV=production`, `APP_KEY`, `APP_URL`, `DATABASE_URL` and `SERVER_PORT=8000`. The remote configuration builds on the server:

```bash
npx cata deploy:setup --config deploy.config.remote.ts
# Create shared/.env on the server before deploying.
npx cata deploy --config deploy.config.remote.ts
```

### Minimal JSON configuration

[`deploy.config.example.json`](./deploy.config.example.json) uses the default remote build and uploads the source with rsync. Replace the placeholder SSH target, then use `--config deploy.config.example.json` for both setup and deploy. Manage the application process separately or use one of the TypeScript configurations for systemd integration.

To deploy the application as a container image instead, use `Containerfile` with `npx cata deploy --config deploy.container.ts` ([guide](https://catapultjs.com/guide/laravel-containers)).
