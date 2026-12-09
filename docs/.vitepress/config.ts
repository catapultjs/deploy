import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv, type HeadConfig, type UserConfigFn } from 'vitepress'
import { buildAgentMarkdown } from './agent_markdown.js'

const siteUrl = 'https://catapultjs.com'
const docsRoot = fileURLToPath(new URL('../', import.meta.url))
const siteDescription =
  'Deploy your applications over SSH with a composable task pipeline, auto-rollback, and multi-server support. No agents, no server dependencies, containers optional.'

// https://vitepress.dev/reference/site-config
const config = defineConfig({
  title: 'Catapult',
  titleTemplate: ':title | Catapult',
  description: siteDescription,
  lang: 'en-US',
  cleanUrls: true,
  vite: { envDir: docsRoot },
  sitemap: {
    hostname: siteUrl,
  },
  buildEnd: async ({ srcDir, outDir }) => {
    await buildAgentMarkdown(srcDir, outDir)
  },
  head: [
    ['link', { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/favicon-32x32.png' }],
    ['link', { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png' }],
    [
      'script',
      {
        'defer': '',
        'src': 'https://umami.jrmc.dev/script.js',
        'data-website-id': 'e3910dee-0a06-45bd-87f7-90623acdcd7c',
      },
    ],
    // OpenGraph — static per-site values; title/description/url injected per page via transformHead
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:site_name', content: 'Catapult' }],
    ['meta', { property: 'og:image', content: `${siteUrl}/og.png` }],
    ['meta', { property: 'og:image:width', content: '1200' }],
    ['meta', { property: 'og:image:height', content: '630' }],
    // Twitter Card
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
    ['meta', { name: 'twitter:image', content: `${siteUrl}/og.png` }],
  ],
  transformHead({ pageData }) {
    const head: HeadConfig[] = []

    const title = pageData.title ? `${pageData.title} | Catapult` : 'Catapult — SSH Deployment Tool'

    const description = (pageData.frontmatter.description as string | undefined) || siteDescription

    const slug = pageData.relativePath.replace(/index\.md$/, '').replace(/\.md$/, '')
    const url = slug ? `${siteUrl}/${slug}` : siteUrl

    head.push(['link', { rel: 'canonical', href: url }])
    head.push(['meta', { property: 'og:url', content: url }])
    head.push(['meta', { property: 'og:title', content: title }])
    head.push(['meta', { property: 'og:description', content: description }])
    head.push(['meta', { name: 'twitter:title', content: title }])
    head.push(['meta', { name: 'twitter:description', content: description }])

    if (pageData.relativePath === 'index.md') {
      head.push([
        'script',
        { type: 'application/ld+json' },
        JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'SoftwareApplication',
          'name': 'Catapult',
          'description': siteDescription,
          'url': siteUrl,
          'applicationCategory': 'DeveloperApplication',
          'operatingSystem': 'Linux, macOS',
          'programmingLanguage': 'TypeScript',
          'license': 'https://github.com/catapultjs/deploy/blob/main/LICENSE',
          'downloadUrl': 'https://www.npmjs.com/package/@catapultjs/deploy',
          'offers': { '@type': 'Offer', 'price': '0', 'priceCurrency': 'USD' },
        }),
      ])
    }

    return head
  },
  themeConfig: {
    nav: [
      { text: 'Home', link: '/' },
      { text: 'Guide', link: '/guide/getting-started' },
      { text: 'Blog', link: '/blog/' },
      { text: 'FAQ', link: '/faq' },
    ],

    sidebar: {
      '/guide/': [
        {
          text: 'Guide',
          items: [
            { text: 'Motivation', link: '/guide/motivation' },
            { text: 'Getting Started', link: '/guide/getting-started' },
            {
              text: 'CLI',
              link: '/guide/cli/',
              items: [
                { text: 'Overview', link: '/guide/cli/' },
                { text: 'version', link: '/guide/cli/version' },
                { text: 'init', link: '/guide/cli/init' },
                { text: 'config:validate', link: '/guide/cli/config-validate' },
                { text: 'deploy:setup', link: '/guide/cli/deploy-setup' },
                { text: 'deploy', link: '/guide/cli/deploy' },
                { text: 'rollback', link: '/guide/cli/rollback' },
                { text: 'status', link: '/guide/cli/status' },
                { text: 'list:releases', link: '/guide/cli/list-releases' },
                { text: 'list:revisions', link: '/guide/cli/list-revisions' },
                { text: 'list:tasks', link: '/guide/cli/list-tasks' },
                { text: 'pipeline', link: '/guide/cli/pipeline' },
                { text: 'task', link: '/guide/cli/task' },
                { text: 'ssh', link: '/guide/cli/ssh' },
                { text: 'run', link: '/guide/cli/run' },
              ],
            },
            { text: 'Pipeline', link: '/guide/pipeline' },
            { text: 'Build configuration', link: '/guide/build' },
            { text: 'Hooks', link: '/guide/hooks' },
            { text: 'API Reference', link: '/guide/api' },
            {
              text: 'Recipes',
              link: '/guide/recipes/',
              collapsed: false,
              items: [
                {
                  text: 'astro <span class="sidebar-badge update">Update</span>',
                  link: '/guide/recipes/astro',
                },
                {
                  text: 'astro_static <span class="sidebar-badge deprecated">deprecated</span>',
                  link: '/guide/recipes/astro_static',
                },
                { text: 'caddy', link: '/guide/recipes/caddy' },
                {
                  text: 'compose <span class="sidebar-badge">experimental</span>',
                  link: '/guide/recipes/compose',
                },
                {
                  text: 'container <span class="sidebar-badge">experimental</span>',
                  link: '/guide/recipes/container',
                },
                {
                  text: 'quadlet <span class="sidebar-badge">experimental</span>',
                  link: '/guide/recipes/quadlet',
                },
                { text: 'git', link: '/guide/recipes/git' },
                {
                  text: 'laravel_go <span class="sidebar-badge">experimental</span>',
                  link: '/guide/recipes/laravel_go',
                },
                {
                  text: 'laravel_rust <span class="sidebar-badge">experimental</span>',
                  link: '/guide/recipes/laravel_rust',
                },
                { text: 'rsync', link: '/guide/recipes/rsync' },
                {
                  text: 'adonisjs <span class="sidebar-badge update">Update</span>',
                  link: '/guide/recipes/adonisjs',
                },
                {
                  text: 'adonisjs_local <span class="sidebar-badge deprecated">deprecated</span>',
                  link: '/guide/recipes/adonisjs_local',
                },
                { text: 'directus', link: '/guide/recipes/directus' },
                { text: 'nestjs', link: '/guide/recipes/nestjs' },
                {
                  text: 'nextjs <span class="sidebar-badge update">Update</span>',
                  link: '/guide/recipes/nextjs',
                },
                {
                  text: 'nextjs_local <span class="sidebar-badge deprecated">deprecated</span>',
                  link: '/guide/recipes/nextjs_local',
                },
                {
                  text: 'nextjs_static <span class="sidebar-badge deprecated">deprecated</span>',
                  link: '/guide/recipes/nextjs_static',
                },
                {
                  text: 'nuxt <span class="sidebar-badge update">Update</span>',
                  link: '/guide/recipes/nuxt',
                },
                {
                  text: 'nuxt_static <span class="sidebar-badge deprecated">deprecated</span>',
                  link: '/guide/recipes/nuxt_static',
                },
                { text: 'pm2', link: '/guide/recipes/pm2' },
                { text: 'redis', link: '/guide/recipes/redis' },
                { text: 'systemd', link: '/guide/recipes/systemd' },
                { text: 'tanstack', link: '/guide/recipes/tanstack' },
                { text: 'vitepress', link: '/guide/recipes/vitepress' },
              ],
            },
            {
              text: 'Creating a Recipe',
              link: '/guide/creating-recipes',
              items: [{ text: 'Monorepo', link: '/guide/monorepo' }],
            },
            { text: 'CI/CD', link: '/guide/ci-cd' },
            { text: 'Programmatic usage', link: '/guide/programmatic' },
            { text: 'JSON Configuration', link: '/guide/json-configuration' },
            { text: 'Agent skill', link: '/guide/agent-skills' },
            { text: 'Deployment Examples', link: '/guide/deployment-examples' },
            { text: 'Laravel Go and Rust in containers', link: '/guide/laravel-containers' },
            { text: 'AdonisJS with Ace', link: '/guide/adonisjs' },
            { text: 'Changelog', link: '/changelog' },
          ],
        },
      ],
    },

    search: {
      provider: 'local',
    },

    socialLinks: [{ icon: 'github', link: 'https://github.com/catapultjs/deploy' }],
  },
})

const configure: UserConfigFn = ({ mode }) => {
  const { VITE_RUSTRAK_PROJECT, VITE_RUSTRAK_KEY } = loadEnv(mode, docsRoot)

  if (!VITE_RUSTRAK_PROJECT || !VITE_RUSTRAK_KEY) {
    return config
  }

  return {
    ...config,
    head: [
      ...(config.head ?? []),
      [
        'script',
        {
          'defer': '',
          'src': 'https://rustrak.jrmc.app/public/web-traffic/script.js',
          'data-project': VITE_RUSTRAK_PROJECT,
          'data-key': VITE_RUSTRAK_KEY,
        },
      ],
    ],
  }
}

export default configure
