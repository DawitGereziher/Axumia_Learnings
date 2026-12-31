import type { MetadataRoute } from 'next';

// Installable web app (phase D, docs/REACH.md). The service worker in public/sw.js keeps the
// practice pages and the app's own scripts on the device, so saved practice works offline.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Axumia Learnings',
    short_name: 'Axumia',
    description: 'Courses, practice and exam preparation for Ethiopian learners.',
    start_url: '/practice',
    scope: '/',
    display: 'standalone',
    background_color: '#0b1020',
    theme_color: '#0b1020',
    icons: [
      { src: '/logo.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/axumia_logo_icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
  };
}
