import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

// Messages and formats per request (phase 6): see src/i18n/request.ts
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  output: "standalone",
  images: {
    // Smaller files for phones on slow networks; browsers that support neither get the original
    formats: ['image/avif', 'image/webp'],
    // Optimised images are kept for a day; replace an asset under a new name to change it sooner
    minimumCacheTTL: 86400,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'pub-690cc2b08ff243269c59174e79778c39.r2.dev',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: '*.r2.dev',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: '*.r2.cloudflarestorage.com',
        port: '',
        pathname: '/**',
      },
    ],
  },
};

export default withNextIntl(nextConfig);
