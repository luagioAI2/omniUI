/**
 * Generates the Android icon set from the Web icon set.
 *
 * One source of truth: `packages/web/src/icons.ts` holds 24x24 stroke paths, and
 * both renderers parse the same strings. That means an icon added once shows up
 * on every platform, and there is no sprite sheet to keep in sync.
 *
 *   node scripts/emit-icons.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('..', import.meta.url)));
const source = join(root, 'packages/web/src/icons.ts');
const target = join(root, 'packages/android/src/main/kotlin/dev/omniui/render/IconSet.kt');

const text = readFileSync(source, 'utf8');
const block = text.match(/export const ICONS[^{]*\{([\s\S]*?)\n\};/);
if (!block) {
  console.error('could not find the ICONS table in packages/web/src/icons.ts');
  process.exit(1);
}

const icons = {};
const entry = /^\s{2}([A-Za-z][A-Za-z0-9]*):\s*\[([\s\S]*?)\],?\s*$/gm;
let match;
while ((match = entry.exec(block[1])) !== null) {
  icons[match[1]] = [...match[2].matchAll(/'([^']*)'/g)].map((p) => p[1]);
}

const names = Object.keys(icons);
if (names.length === 0) {
  console.error('parsed zero icons — the file format probably changed');
  process.exit(1);
}

const escape = (value) => value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

const lines = [
  'package dev.omniui.render',
  '',
  '/**',
  ' * The shared icon set, generated from `packages/web/src/icons.ts`.',
  ' *',
  ' * Paths are 24x24 stroke outlines. Both renderers parse the same strings, so an',
  ' * icon added once appears on every platform with no build step and no sprite',
  ' * sheet. Colour and stroke width come from the token table, never from here.',
  ' *',
  ' * Regenerate with: node scripts/emit-icons.mjs',
  ' */',
  'object IconSet {',
  `  /** ${names.length} icons. */`,
  '  val paths: Map<String, List<String>> = mapOf(',
];
for (const name of names) {
  lines.push(`    "${name}" to listOf(`);
  for (const path of icons[name]) lines.push(`      "${escape(path)}",`);
  lines.push('    ),');
}
lines.push('  )', '}', '');

writeFileSync(target, lines.join('\n'), 'utf8');
console.log(`✓ IconSet.kt  ${names.length} icons  (${lines.length} lines)`);
