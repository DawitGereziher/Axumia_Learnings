#!/usr/bin/env node
/**
 * Checks the translation catalogues in messages/ (run in CI with `npm run i18n:check`):
 *  1. every message in every language parses as ICU MessageFormat and formats with sample values;
 *  2. a translation has no key that English lacks, and uses the same arguments and tags as English;
 *  3. every t('key') in src/ names a message that exists in English, in the namespace its
 *     useTranslations/getTranslations call gave.
 * Missing translations are allowed: next-intl falls back to English key by key. Their count is printed.
 *  4. a language listed in completeLocales (src/i18n/locales.ts) has every message, apart from the
 *     admin console (pages.admin), which stays in English.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createTranslator } from 'next-intl';

const root = new URL('..', import.meta.url).pathname;
const messagesDir = join(root, 'messages');
const problems = [];

function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}

/** Top-level argument names and rich-text tags of an ICU message. */
function shape(message) {
  const args = new Set();
  const tags = new Set();
  let depth = 0;
  for (let i = 0; i < message.length; i++) {
    const c = message[i];
    if (c === "'" && /[{}<]/.test(message[i + 1] ?? '')) { i = message.indexOf("'", i + 1); if (i < 0) break; continue; }
    if (c === '{') {
      const m = /^\{\s*([A-Za-z_][\w]*)/.exec(message.slice(i));
      if (m && depth % 2 === 0) args.add(m[1]);
      depth++;
    } else if (c === '}') depth--;
    else if (c === '<') {
      const m = /^<\/?([A-Za-z][\w-]*)\s*\/?>/.exec(message.slice(i));
      if (m) tags.add(m[1]);
    }
  }
  return { args, tags };
}

function sample(message) {
  const { args, tags } = shape(message);
  const values = {};
  for (const a of args) values[a] = /count|total|number|seconds|minutes|hours|days|value|n$|pct|percent|score|level/i.test(a) ? 2 : 'x';
  for (const t of tags) values[t] = (chunks) => chunks;
  return { values, rich: tags.size > 0 };
}

const locales = readdirSync(messagesDir).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, ''));
const catalogs = Object.fromEntries(locales.map((l) => [l, JSON.parse(readFileSync(join(messagesDir, `${l}.json`), 'utf8'))]));
const flat = Object.fromEntries(locales.map((l) => [l, flatten(catalogs[l])]));
if (!flat.en) throw new Error('messages/en.json is missing');

for (const locale of locales) {
  let failed = null;
  const t = createTranslator({ locale, messages: catalogs[locale], onError: (e) => { failed = e; } });
  for (const [key, message] of Object.entries(flat[locale])) {
    if (typeof message !== 'string') { problems.push(`${locale}: ${key} is not a string`); continue; }
    if (locale !== 'en') {
      if (!(key in flat.en)) { problems.push(`${locale}: ${key} has no English message`); continue; }
      const a = shape(flat.en[key]);
      const b = shape(message);
      const diff = (x, y) => [...x].filter((v) => !y.has(v));
      const extra = diff(b.args, a.args);
      if (extra.length) problems.push(`${locale}: ${key} uses arguments English doesn't: ${extra.join(', ')}`);
      if (diff(a.tags, b.tags).length || diff(b.tags, a.tags).length) problems.push(`${locale}: ${key} has different tags from English`);
    }
    failed = null;
    const { values, rich } = sample(message);
    try {
      if (rich) t.rich(key, values); else t(key, values);
    } catch (e) { failed = e; }
    if (failed) problems.push(`${locale}: ${key} doesn't format: ${failed.message ?? failed}`);
  }
}

// Keys used in code
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx?|jsx?)$/.test(name) && !/\.(spec|test)\./.test(name)) out.push(p);
  }
  return out;
}
let used = 0;
for (const file of walk(join(root, 'src'))) {
  const src = readFileSync(file, 'utf8');
  const decls = [];
  const declRe = /const\s+(\w+)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\(\s*(?:'([^']*)'|\{[^}]*namespace:\s*'([^']*)'[^}]*\})?\s*\)/g;
  for (const m of src.matchAll(declRe)) decls.push({ at: m.index, name: m[1], ns: m[2] ?? m[3] ?? '' });
  for (const name of new Set(decls.map((d) => d.name))) {
    const callRe = new RegExp(`\\b${name}(?:\\.(?:rich|markup|raw|has))?\\(\\s*'([^']+)'`, 'g');
    for (const m of src.matchAll(callRe)) {
      const decl = decls.filter((d) => d.name === name && d.at < m.index).pop();
      if (!decl) continue;
      const key = decl.ns ? `${decl.ns}.${m[1]}` : m[1];
      used++;
      if (!(key in flat.en)) {
        const line = src.slice(0, m.index).split('\n').length;
        problems.push(`${relative(root, file)}:${line}: ${key} is not in messages/en.json`);
      }
    }
  }
}

// Languages marked complete must stay complete
const localesSource = readFileSync(join(root, 'src/i18n/locales.ts'), 'utf8');
const completeMatch = /completeLocales[^=]*=\s*\[([^\]]*)\]/.exec(localesSource);
if (!completeMatch) problems.push('src/i18n/locales.ts: completeLocales not found');
const complete = completeMatch ? [...completeMatch[1].matchAll(/'([a-z-]+)'/g)].map((m) => m[1]) : [];
const ENGLISH_ONLY = ['pages.admin.'];
for (const locale of complete.filter((l) => l !== 'en')) {
  if (!flat[locale]) { problems.push(`${locale} is in completeLocales but has no catalogue`); continue; }
  const missing = Object.keys(flat.en).filter((k) => !(k in flat[locale]) && !ENGLISH_ONLY.some((p) => k.startsWith(p)));
  if (missing.length) {
    problems.push(`${locale} is marked complete but lacks ${missing.length} message(s): ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? ', …' : ''}`);
  }
}

const enCount = Object.keys(flat.en).length;
for (const locale of locales.filter((l) => l !== 'en')) {
  const have = Object.keys(flat[locale]).filter((k) => k in flat.en).length;
  console.log(`${locale}: ${have} of ${enCount} messages translated; the rest show in English.`);
}
console.log(`${used} message keys used in src/ checked.`);
if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n` + problems.map((p) => `  - ${p}`).join('\n'));
  process.exit(1);
}
console.log('Translation catalogues are valid.');
