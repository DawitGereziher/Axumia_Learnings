#!/usr/bin/env node
// Low-end phone budget (phase D, docs/REACH.md): the JavaScript a learner's phone downloads
// for the pages they use most, compressed as it travels. Run after `npm run build`.
// Fails when a page goes over its budget, so a new dependency can't quietly slow cheap phones.
import { readFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const NEXT = join(process.cwd(), '.next');
// Budgets in kB of gzipped JavaScript: the shared framework files, the layout and the page.
const BUDGETS = {
  '/practice': 240,
  '/practice/[id]': 240,
  '/my-skills': 240,
  '/courses/[slug]/learn': 260,
  '/dashboard': 250,
  '/tg': 230,
};

const shared = JSON.parse(readFileSync(join(NEXT, 'build-manifest.json'), 'utf8'));
const sizes = new Map();
function gz(file) {
  if (!sizes.has(file)) sizes.set(file, gzipSync(readFileSync(join(NEXT, file))).length);
  return sizes.get(file);
}

let failed = false;
for (const [route, budget] of Object.entries(BUDGETS)) {
  const manifest = join(NEXT, 'server', 'app', route, 'page_client-reference-manifest.js');
  if (!existsSync(manifest)) {
    console.error(`✗ ${route}: no build output (run npm run build first)`);
    failed = true;
    continue;
  }
  const src = readFileSync(manifest, 'utf8');
  const json = JSON.parse(src.slice(src.indexOf('= {') + 2).replace(/;\s*$/, ''));
  const files = new Set([...(shared.rootMainFiles ?? []), ...(shared.polyfillFiles ?? [])]);
  for (const list of Object.values(json.entryJSFiles ?? {})) for (const f of list) files.add(f);
  const kb = [...files].reduce((n, f) => n + gz(f), 0) / 1024;
  const ok = kb <= budget;
  if (!ok) failed = true;
  console.log(`${ok ? '✓' : '✗'} ${route}: ${kb.toFixed(0)} kB of ${budget} kB`);
}
if (failed) {
  console.error('A page is over the low-end phone budget. See docs/REACH.md.');
  process.exit(1);
}
