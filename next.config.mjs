import { readFileSync } from 'node:fs';

/** Next.js server runtime required for /api/push routes. */
const {version:pwaVersion}=JSON.parse(readFileSync(new URL('./package.json',import.meta.url),'utf8'));
const nextConfig = {
  images: { unoptimized: true },
  async rewrites() {
    return [
      { source: '/supabase/:path*', destination: 'https://tpwkmoxxzjfdsqsomhhr.supabase.co/:path*' },
      { source: '/supabase-storage/:path*', destination: 'https://tpwkmoxxzjfdsqsomhhr.storage.supabase.co/:path*' },
    ];
  },
  env: {
    NEXT_PUBLIC_CONNECT_PWA_VERSION: pwaVersion,
    NEXT_PUBLIC_CONNECT_PWA_BUILD: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_GIT_COMMIT_SHA || process.env.NEXT_PUBLIC_CONNECT_PWA_BUILD || 'unknown',
    NEXT_PUBLIC_SUPABASE_URL: 'https://tpwkmoxxzjfdsqsomhhr.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_tAg8rPwuBNcA2iPF7voc2Q_vsKUpyZa',
  },
};
export default nextConfig;
