#!/usr/bin/env node
/**
 * npx react-native-bg-timer-plus manifest --types dataSync,shortService [--special-use "why"]
 *   [--no-notification-permission] [--exact-alarm SCHEDULE_EXACT_ALARM|USE_EXACT_ALARM]
 * npx react-native-bg-timer-plus doctor   (finds duplicate RNBackgroundTimer packages)
 */
'use strict';
const fs = require('fs');
const path = require('path');

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const cmd = process.argv[2];
if (cmd === 'manifest') {
  const { manualManifestSnippet } = require('../plugin/build/manifest');
  const types = (arg('--types') || 'dataSync').split(',').filter(Boolean);
  process.stdout.write(
    manualManifestSnippet({
      enabled: true,
      types,
      specialUseSubtype: arg('--special-use'),
      notificationPermission: !process.argv.includes('--no-notification-permission'),
      exactAlarmPermission: arg('--exact-alarm') || 'none',
    }) + '\n'
  );
} else if (cmd === 'doctor') {
  const root = process.cwd();
  const nm = path.join(root, 'node_modules');
  const hits = [];
  const check = (dir) => {
    const pj = path.join(dir, 'package.json');
    if (!fs.existsSync(pj)) return;
    const java = path.join(dir, 'android');
    const ios = path.join(dir, 'ios');
    const grep = (d) => {
      if (!fs.existsSync(d)) return false;
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory() && e.name !== 'build' && grep(p)) return true;
        if (e.isFile() && /\.(java|kt|m|mm)$/.test(e.name)) {
          const s = fs.readFileSync(p, 'utf8');
          if (s.includes('"RNBackgroundTimer"') || /@interface RNBackgroundTimer\b/.test(s))
            return true;
        }
      }
      return false;
    };
    if (grep(java) || grep(ios)) {
      const j = JSON.parse(fs.readFileSync(pj, 'utf8'));
      hits.push(`${path.relative(root, dir)} -> ${j.name}@${j.version}`);
    }
  };
  if (fs.existsSync(nm)) {
    for (const e of fs.readdirSync(nm)) {
      if (e.startsWith('.')) continue;
      if (e.startsWith('@'))
        fs.readdirSync(path.join(nm, e)).forEach((s) => check(path.join(nm, e, s)));
      else check(path.join(nm, e));
    }
  }
  if (hits.length <= 1) {
    console.log(
      hits.length
        ? `OK: one RNBackgroundTimer provider:\n  ${hits[0]}`
        : 'No RNBackgroundTimer provider found.'
    );
  } else {
    console.error(
      `ERROR: ${hits.length} packages provide the native module RNBackgroundTimer:\n  ${hits.join(
        '\n  '
      )}`
    );
    console.error(
      'Keep one. Recommended: "react-native-background-timer": "npm:react-native-bg-timer-plus@^2.5.0"'
    );
    process.exitCode = 1;
  }
} else {
  console.log(
    'Usage:\n  react-native-bg-timer-plus manifest --types dataSync[,shortService] [--special-use "why"] [--no-notification-permission] [--exact-alarm SCHEDULE_EXACT_ALARM|USE_EXACT_ALARM]\n  react-native-bg-timer-plus doctor'
  );
}
