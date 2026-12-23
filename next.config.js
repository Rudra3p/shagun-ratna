/** @type {import('next').NextConfig} */

// Extract clean domain string if present, with fallback
const getR2Hostname = () => {
  const envUrl = process.env.R2_PUBLIC_DOMAIN;
  if (!envUrl) return 'pub-3e6442832e1e4d26bb905e2268326caa.r2.dev';
  
  return envUrl
    .replace('https://', '')
    .replace('http://', '')
    .split('/')[0];
};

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
      {
        protocol: 'https',
        hostname: getR2Hostname(), 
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
