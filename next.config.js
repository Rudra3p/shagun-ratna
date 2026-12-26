/** @type {import('next').NextConfig} */

const nextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  serverExternalPackages: ['cloudinary'],

  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'res.cloudinary.com',
      },
    ],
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
