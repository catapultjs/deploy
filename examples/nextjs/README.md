This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Deploy a static export with Catapult

From the Catapult repository root, run `npm run build` once. In `examples/nextjs`, run `npm install --no-save ../..` and adapt the SSH host and deploy path in `deploy.static.ts`.

```bash
npx cata deploy:setup --config deploy.static.ts
npx cata deploy --config deploy.static.ts
```

This config sets `NEXT_STATIC_EXPORT=1` for the local build. Next.js exports to `out/`, and Catapult publishes its contents under `current/` for your web server to serve. For a build without deployment, run `NEXT_STATIC_EXPORT=1 npm run build`. Regular builds use standalone output.

See [Static site exports](https://catapultjs.com/guide/build#static-site-exports) for the shared options.
