import type { NextConfig } from "next";

// The brand icon routes read the default icon (and any logo saved as a /public path)
// from disk at runtime, so those files must ship inside their serverless functions.
const PUBLIC_IMAGES = ['./public/**/*.{png,jpg,jpeg,webp,gif,ico,svg}']

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    '/api/brand-icon': PUBLIC_IMAGES,
    '/favicon.ico': PUBLIC_IMAGES,
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**',
      },
    ],
  },
  async redirects() {
    return [
      { source: '/login', destination: '/sign-in', permanent: true },
      { source: '/signup', destination: '/sign-up', permanent: true },
    ]
  },
};

export default nextConfig;
