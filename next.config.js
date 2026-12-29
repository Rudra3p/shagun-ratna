/** @type {import('next').NextConfig} */
const { initOpenNextCloudflareForDev } = require('@opennextjs/cloudflare');

if (process.argv.includes('dev')) {
  initOpenNextCloudflareForDev();
}

const PRIVATE_HEADERS = [
  {
    key: 'Cache-Control',
    value: 'private, no-store, no-cache, must-revalidate',
  },
  {
    key: 'CDN-Cache-Control',
    value: 'no-store',
  },
  {
    key: 'Pragma',
    value: 'no-cache',
  },
];

const PUBLIC_ASSET_HEADERS = [
  {
    key: 'Cache-Control',
    value: 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400',
  },
  {
    key: 'CDN-Cache-Control',
    value: 'public, max-age=604800, stale-while-revalidate=86400',
  },
];

const nextConfig = {
  poweredByHeader: false,

  images: {
    // Images are served directly from Cloudinary (auto-optimized) and static
    // pre-compressed .webp assets in /public, avoiding /_next/image optimization quotas.
    unoptimized: true,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'res.cloudinary.com',
      },
    ],
  },

  async headers() {
    // Note: Next.js automatically sends `public, max-age=31536000, immutable` for /_next/static/*
    // in production, so we leave /_next/static/* untouched to avoid breaking `next dev`.
    return [
      {
        source: '/:path((?!_next/static|admin|api).*\\.(?:webp|png|jpg|jpeg|svg|ico|woff2))',
        headers: PUBLIC_ASSET_HEADERS,
      },
      {
        source: '/admin/:path*',
        headers: PRIVATE_HEADERS,
      },
      {
        source: '/api/admin/:path*',
        headers: PRIVATE_HEADERS,
      },
      {
        source: '/api/cron/:path*',
        headers: PRIVATE_HEADERS,
      },
      {
        source: '/api/inquiry',
        headers: PRIVATE_HEADERS,
      },
    ];
  },

  async redirects() {
    return [
      { source: '/home', destination: '/', permanent: true },
    ];
  },
  experimental: {
    preloadEntriesOnStart: false,
  },
};

module.exports = nextConfig;
