#!/usr/bin/env node
// Design-system guard (checklist part 10, docs/DESIGN_SYSTEM.md).
//
// Screens used to write text and panel colours from the dark theme straight into their styles
// (#94a3b8 text, rgba(15,23,42,…) cards), so the light theme showed light grey text on white.
// They now use theme tokens (var(--text-secondary), var(--card-bg)…). This check fails when a
// fixed dark-theme text or panel colour comes back. Brand and status colours on solid buttons
// are allowed: white or dark text on a coloured button reads the same in both themes.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('../src', import.meta.url).pathname;

// Surfaces that stay dark in both themes on purpose (the video player), and files that open
// pull requests still change; they move to tokens when those land.
const ALLOWED = [
  'app/courses/[slug]/learn/page.tsx',
  'app/courses/[slug]/page.tsx',
  'app/courses/page.tsx',
  'app/instructor/courses/',
  'components/instructor/course-editor/',
  'app/leaderboard/',
  'components/ProtectedYouTubePlayer.tsx',
  'components/media/',
];

const NEUTRAL_TEXT = ['f8fafc', 'e2e8f0', 'f1f5f9', '94a3b8', 'cbd5e1', '475569', '334155', '64748b', '9ca3af'];
const TEXT_RE = new RegExp(`(^|[^a-zA-Z])color(: ?'|=")#(${NEUTRAL_TEXT.join('|')})['"]`, 'i');
const PANEL_RE = /background(Color)?: ?'(#0f172a|#020617|#09090b|#18181b|#0d1117|rgba\(15, ?23, ?42[^']*)'/i;

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx?$/.test(name) ? [p] : [];
  });
}

const problems = [];
for (const file of files(ROOT)) {
  const rel = relative(ROOT, file);
  if (ALLOWED.some((a) => rel === a || (a.endsWith('/') && rel.startsWith(a)))) continue;
  readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    if (TEXT_RE.test(line)) problems.push(`${rel}:${i + 1}: fixed text colour; use var(--text-primary|secondary|muted)`);
    if (PANEL_RE.test(line)) problems.push(`${rel}:${i + 1}: fixed dark panel; use var(--card-bg) or var(--bg-surface)`);
  });
}

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} fixed dark-theme colours. See docs/DESIGN_SYSTEM.md.`);
  process.exit(1);
}
console.log('Colours use the theme tokens.');
