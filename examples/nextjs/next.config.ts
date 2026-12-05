import type { NextConfig } from 'next'

const staticExport = process.env.NEXT_STATIC_EXPORT === '1'

const nextConfig: NextConfig = {
  output: staticExport ? 'export' : 'standalone',
  ...(staticExport ? { images: { unoptimized: true } } : {}),
}

export default nextConfig
