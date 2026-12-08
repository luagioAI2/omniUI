/**
 * Cross-platform consistency check.
 *
 * Feeds the same bundle to both platforms and compares what each *understands*:
 *
 *   JS  → snapshot()   (packages/core/src/snapshot.ts)
 *   JS  → FrameParser → Snapshot.of()  (packages/android/.../Snapshot.kt, via JVM)
 *
 * The two snapshots must match node for node. That is the property the whole
 * framework is selling — one tree of intent, identical on every end — and it is
 * checkable without a device, because neither platform has rendered anything at
 * this point.
 *
 *   node scripts/check-consistency.mjs
 *
 * Exit code 1 on the first divergence, with the path of the offending node.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('..', import.meta.url)));
register(new URL('../tests/resolve-hooks.mjs', import.meta.url).href, import.meta.url);

const { boot, tokens: appTokens } = await import(
  new URL('../build/examples/mall/src/boot.js', import.meta.url).href
);
const { snapshot, flatten, diffSnapshots } = await import(
  new URL('../build/packages/core/src/snapshot.js', import.meta.url).href
);
// ---------------------------------------------------------------------------
// 1. Drive the app and collect frames, exactly as the other harnesses do.
// ---------------------------------------------------------------------------
const commits = [];
const app = boot({ host: { commit: (update) => commits.push(update) }, initial: 'login' });
app.setViewport(390, 844);
app.dispatch({ kind: 'change', id: 'phone', value: '13800138000' });
app.dispatch({ kind: 'action', id: 'submit' });
app.dispatch({ kind: 'action', id: 'create' });

const frames = commits.map((commit, index) => ({ index, page: commit.page, frame: commit.frame.root }));

// ---------------------------------------------------------------------------
// 2. Web-side snapshots.
// ---------------------------------------------------------------------------
/*
 * The app's own theme, not the base tokens.
 *
 * Both ends must resolve against the same table or every colour differs: the
 * framework default for `bg-page` is #F2F2F7 while the mall overrides it to
 * #F4F5FA. Comparing base tokens against app tokens would report 11 divergences
 * per frame, none of them real.
 */
const webSnapshots = frames.map((entry) =>
  snapshot(entry.frame, { tokens: appTokens, resolveLengths: true }),
);

// ---------------------------------------------------------------------------
// 3. Android-side snapshots, produced by the real Kotlin parser on a JVM.
//
// The runner is a small Kotlin program that reads frame JSON on stdin and writes
// snapshots as JSON lines. If the JVM classpath is unavailable the check degrades
// to "web only" rather than silently passing.
// ---------------------------------------------------------------------------
/*
 * Classpath resolution order:
 *   1. OMNI_ANDROID_CLASSPATH, when the caller knows better
 *   2. build/android-snapshot, produced by `npm run build:android-snapshot`
 * If neither is usable the check reports SKIP loudly rather than passing quietly.
 */
const defaultSnapshotDir = join(root, 'build/android-snapshot');
const separator = process.platform === 'win32' ? ';' : ':';
// The directory holds the classes; the jars beside it hold Kotlin stdlib and
// org.json, which a class directory alone does not provide.
const defaultClasspath = existsSync(defaultSnapshotDir)
  ? [
      defaultSnapshotDir,
      ...readdirSync(defaultSnapshotDir)
        .filter((name) => name.endsWith('.jar'))
        .map((name) => join(defaultSnapshotDir, name)),
    ].join(separator)
  : null;
const classpath = process.env['OMNI_ANDROID_CLASSPATH'] ?? defaultClasspath;
const tokensJson = readFileSync(join(root, 'examples/mall/android-assets/tokens.json'), 'utf8');

/**
 * Classpath handling, so one env var can carry several entries on any OS.
 *
 * The literal separator differs (`;` on Windows, `:` elsewhere) and a Windows path
 * such as `C:\...` contains a colon, so splitting on `:` alone would break every
 * entry. `OMNI_ANDROID_CLASSPATH` therefore takes entries separated by the
 * platform delimiter, and also accepts a pre-joined string.
 */
function classpathEntries(value) {
  if (!value) return [];
  const separator = process.platform === 'win32' ? ';' : ':';
  return value
    .split(separator)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

const entries = classpathEntries(classpath);

let androidSnapshots = null;
if (entries.length > 0 && entries.every((entry) => existsSync(entry))) {
  const input = JSON.stringify({
    tokens: tokensJson,
    frames: commits.map((commit) => JSON.stringify(commit)),
  });
  try {
    const output = execFileSync(
      'java',
      ['-cp', entries.join(process.platform === 'win32' ? ';' : ':'), 'dev.omniui.render.SnapshotRunnerKt'],
      { input, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
    );
    androidSnapshots = JSON.parse(output);
  } catch (error) {
    console.error('android snapshot runner failed:');
    console.error(error.stderr ?? error.message);
    process.exit(1);
  }
} else if (entries.length > 0) {
  const missing = entries.filter((entry) => !existsSync(entry));
  console.error(`OMNI_ANDROID_CLASSPATH has missing entries: ${missing.join(', ')}`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 4. Compare.
// ---------------------------------------------------------------------------
let failures = 0;
const fail = (message) => {
  failures++;
  console.log(`FAIL  ${message}`);
};
const pass = (message) => console.log(`ok    ${message}`);

console.log(`frames: ${frames.length}  (${[...new Set(frames.map((f) => f.page))].join(', ')})`);

if (!androidSnapshots) {
  console.log('');
  console.log('SKIP  android comparison — OMNI_ANDROID_CLASSPATH is not set.');
  console.log('      Set it to the compiled Kotlin classes to enable the cross-platform diff:');
  console.log('      OMNI_ANDROID_CLASSPATH=<dir with dev/omniui/...> npm run check:consistency');
  if (failures > 0) process.exit(1);
  process.exit(0);
}

if (androidSnapshots.length !== webSnapshots.length) {
  fail(`frame count differs: web ${webSnapshots.length}, android ${androidSnapshots.length}`);
}

// The Android side reports keys under `root`; flatten both to the same shape.
const toComparable = (node) => ({
  kind: node.kind,
  key: node.key,
  layout: node.layout,
  style: node.style,
  children: node.children ?? [],
});

const pairs = Math.min(webSnapshots.length, androidSnapshots.length);
for (let i = 0; i < pairs; i++) {
  const web = webSnapshots[i];
  const android = toComparable(androidSnapshots[i].root ?? androidSnapshots[i]);
  const diffs = diffSnapshots(web, android);
  const page = frames[i]?.page ?? '?';

  if (diffs.length === 0) {
    const count = flatten(web).length;
    pass(`frame ${i} (${page}) — ${count} nodes identical`);
    continue;
  }

  fail(`frame ${i} (${page}) — ${diffs.length} divergence(s)`);
  for (const diff of diffs.slice(0, 8)) {
    console.log(`        ${diff.path}`);
    if (diff.before) console.log(`          web:     ${diff.before}`);
    if (diff.after) console.log(`          android: ${diff.after}`);
    if (!diff.after) console.log('          android: (missing)');
  }
  if (diffs.length > 8) console.log(`        … and ${diffs.length - 8} more`);
}

// ---------------------------------------------------------------------------
// 5. Independent invariants, checked on the Web snapshot alone.
//
// The raw-number check needs *unresolved* snapshots: once lengths are resolved,
// `size-banner` is a perfectly legal `148` and checking that would flag every
// correct page.
// ---------------------------------------------------------------------------
const sourceSnapshots = frames.map((entry) => snapshot(entry.frame, { tokens: appTokens }));
const withRawNumbers = sourceSnapshots.flatMap((entry) =>
  flatten(entry).filter(([, line]) => /"(width|height|minHeight)":\d/.test(line)),
);
if (withRawNumbers.length === 0) pass('no raw pixel values in any frame');
else fail(`${withRawNumbers.length} node(s) carry raw numbers: ${withRawNumbers[0]?.[0]}`);

const kinds = new Set(webSnapshots.flatMap((entry) => flatten(entry).map(([, line]) => line.split('(')[0])));
pass(`kinds exercised: ${[...kinds].sort().join(', ')}`);

console.log('');
if (failures === 0) {
  console.log('cross-platform snapshots agree');
  process.exit(0);
}
console.log(`${failures} check(s) FAILED`);
process.exit(1);
