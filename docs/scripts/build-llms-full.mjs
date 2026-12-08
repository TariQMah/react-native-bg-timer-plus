#!/usr/bin/env node
/**
 * Builds llms-full.txt (the "full" variant from https://llmstxt.org): README + AGENTS + CHANGELOG + skill,
 * concatenated, with repo-relative links made absolute.
 *
 *   node docs/scripts/build-llms-full.mjs          write llms-full.txt
 *   node docs/scripts/build-llms-full.mjs --check  exit 1 if it is stale, or if a relative link is broken (CI)
 */
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REPO = 'farisbasha/react-native-bg-timer-plus';
const BLOB = `https://github.com/${REPO}/blob/main/`;
const TREE = `https://github.com/${REPO}/tree/main/`;
const RAW = `https://raw.githubusercontent.com/${REPO}/main/`;
const IMAGE_EXT = /\.(png|jpe?g|gif|svg|webp|avif)$/i;
const OUT = 'llms-full.txt';
const DOCS = ['README.md', 'AGENTS.md', 'skills/react-native-bg-timer-plus/SKILL.md', 'CHANGELOG.md'];

function absolutise(target, fromDir) {
  if (/^(https?:|mailto:|#|data:)/i.test(target)) return target;
  const [pathPart, hash = ''] = target.split('#');
  const repoPath = posix.normalize(posix.join(fromDir, pathPart)).replace(/^\.\//, '');
  if (repoPath === OUT) return BLOB + OUT;
  const onDisk = join(ROOT, repoPath);
  if (repoPath.startsWith('..') || !existsSync(onDisk)) {
    throw new Error(`Broken relative link: ${target} (from ${fromDir || '.'})`);
  }
  const base = IMAGE_EXT.test(repoPath) ? RAW : statSync(onDisk).isDirectory() ? TREE : BLOB;
  return base + repoPath + (hash ? `#${hash}` : '');
}

function rewrite(md, fromDir) {
  return md
    .split(/(^```[\s\S]*?^```)/m)
    .map((chunk, i) =>
      i % 2 === 1
        ? chunk
        : chunk
            .replace(/\]\(([^)\s]+)(\s+"[^"]*")?\)/g, (m, t, title = '') => `](${absolutise(t, fromDir)}${title})`)
            .replace(/\b(src|href)="([^"]+)"/g, (m, a, t) => `${a}="${absolutise(t, fromDir)}"`)
    )
    .join('');
}

let out =
  '# react-native-bg-timer-plus\n\n' +
  '> Maintained drop-in replacement for react-native-background-timer (2.4.1, unmaintained since 2020): same API and native module (RNBackgroundTimer), New + Old Architecture, real native cancel, drift-free intervals, opt-in Android foreground service, Jest mock.\n\n' +
  'This file is the "full" variant from https://llmstxt.org: every listed document, concatenated, with absolute links.\n' +
  `Source: https://github.com/${REPO}\n`;
for (const p of DOCS) {
  const dir = posix.dirname(p) === '.' ? '' : posix.dirname(p);
  out += `\n---\n\n<!-- file: ${p} -->\n\n${rewrite(readFileSync(join(ROOT, p), 'utf8'), dir).trim()}\n`;
}

const current = existsSync(join(ROOT, OUT)) ? readFileSync(join(ROOT, OUT), 'utf8') : null;
if (process.argv.includes('--check')) {
  if (current !== out) {
    console.error(`stale: ${OUT} (run: node docs/scripts/build-llms-full.mjs)`);
    process.exit(1);
  }
  console.log('llms-full.txt in sync');
} else if (current !== out) {
  writeFileSync(join(ROOT, OUT), out);
  console.log(`wrote ${OUT}`);
}
