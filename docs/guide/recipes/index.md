---
description: Drop-in Catapult recipes for Astro, AdonisJS, Caddy, Docker and Podman (Compose, plain containers or Quadlet), Laravel Go and Laravel Rust, Directus, NestJS, Next.js, Nuxt, PM2, Redis, systemd, TanStack, VitePress, git and rsync.
---

# Recipes

Recipes are importable modules that register tasks. Application recipes usually insert deployment steps; service recipes such as systemd and Caddy require explicit pipeline placement.

| Recipe                                                                      | Description                                                       |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| [astro](./astro)                                                            | Astro remote build for server output                              |
| [astro_static](./astro_static) <Badge type="info" text="deprecated" />                                              | Astro static site with local build                                |
| [caddy](./caddy)                                                            | Validate, reload, and upload Caddy configuration                  |
| [compose](./compose) <Badge type="warning" text="experimental" />           | Compose stack with Docker or Podman, image over SSH               |
| [container](./container) <Badge type="warning" text="experimental" />       | Containers from one image with Docker or Podman, no Compose       |
| [quadlet](./quadlet) <Badge type="warning" text="experimental" />           | systemd services with Podman Quadlet, image over SSH              |
| [git](./git)                                                                | Clone the repository and log revisions                            |
| [laravel_go](./laravel_go) <Badge type="warning" text="experimental" />     | Laravel Go binary, built on the server, locally or in a container |
| [laravel_rust](./laravel_rust) <Badge type="warning" text="experimental" /> | Laravel Rust binary, built on the server or in a container        |
| [rsync](./rsync)                                                            | Transfer files via rsync                                          |
| [adonisjs](./adonisjs)                                                      | AdonisJS, built on the server, locally or in a container          |
| [adonisjs_local](./adonisjs_local) <Badge type="info" text="deprecated" />  | Use `adonisjs` with `build.location: local`                       |
| [directus](./directus)                                                      | Directus schema and database tasks                                |
| [nestjs](./nestjs)                                                          | NestJS remote build using standard Node.js tasks                  |
| [nextjs](./nextjs)                                                          | Next.js, built on the server, locally or in a container           |
| [nextjs_local](./nextjs_local) <Badge type="info" text="deprecated" />      | Use `nextjs` with `build.location: local`                         |
| [nextjs_static](./nextjs_static) <Badge type="info" text="deprecated" />                                            | Next.js static export with local build                            |
| [nuxt](./nuxt)                                                              | Nuxt build and static generation tasks                            |
| [nuxt_static](./nuxt_static) <Badge type="info" text="deprecated" />                                                | Nuxt static site with local generation                            |
| [pm2](./pm2)                                                                | Process management with PM2                                       |
| [redis](./redis)                                                            | Flush one, many, or all Redis databases                           |
| [systemd](./systemd)                                                        | Restart, reload, inspect, and read logs for services              |
| [tanstack](./tanstack)                                                      | TanStack Start remote build for Node.js server output             |
| [vitepress](./vitepress)                                                    | Build VitePress locally and upload static artifacts               |

## Choosing a deployment approach

See [Build configuration](../build) for the shared options.

| Application / recipe                                                                                                   | Build location                                           | File transfer                                                                 | Runtime                                                |
| ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------ |
| `adonisjs`, `astro`, `nestjs`, `nextjs`, `nuxt`, `tanstack`                                                            | Server                                                   | Core upload by default; Git or rsync can replace it                           | Node.js with PM2, systemd, or your own process manager |
| `adonisjs` (`build.location: local` or `container`)                                                                    | Local or local container, with production dependencies   | Recipe uploads build output                                                   | Node.js with a process manager                         |
| `nextjs` (`build.location: local` or `container`)                                                                      | Local, or local container                                | Recipe uploads standalone output                                              | Node.js with a process manager                         |
| `astro_static`, `nextjs_static`, `nuxt_static`                                                                         | Local                                                    | Core upload sends the generated static directory                              | Static web server                                      |
| `vitepress`                                                                                                            | Local                                                    | Recipe uploads generated documentation                                        | Static web server                                      |
| `compose` <Badge type="warning" text="experimental" />                                                                 | Local, or on the servers                                 | Recipe streams the image over SSH, or through a registry                      | Docker or Podman with Compose                          |
| `container` <Badge type="warning" text="experimental" />                                                               | Local, or on the servers                                 | Recipe streams the image over SSH, or through a registry                      | Docker or Podman containers                            |
| `quadlet` <Badge type="warning" text="experimental" />                                                                 | Local, or on the servers                                 | Recipe streams the image over SSH, or through a registry                      | Podman containers run by systemd                       |
| `laravel_go` <Badge type="warning" text="experimental" />, `laravel_rust` <Badge type="warning" text="experimental" /> | Server, local, or local container of the server platform | Core upload, Git or rsync for server builds; recipe uploads the binary otherwise | Binary run by your process manager (systemd)           |

Choose one provider of `deploy:update_code`. Do not combine Git or rsync with a recipe that already owns artifact delivery unless you deliberately replace its pipeline. A Git transfer deploys repository content, not your locally generated output.

Application build recipes do not automatically choose a process manager. Import `pm2` for its deployment reload steps, or explicitly place `systemd:restart` after `deploy:publish`. Caddy can serve static output or proxy to the application's port; its upload/reload tasks also need explicit placement.

For first-time systemd installation, follow the [bootstrap example](./systemd#first-installation). For complete configurations, see [Deployment Examples](/guide/deployment-examples).
