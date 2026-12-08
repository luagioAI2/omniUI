/**
 * Runs the Android bundle exactly the way the Kotlin shell will: evaluate it in
 * an isolated context with `__omniNative` pre-installed, then drive it through
 * `__omniHost`. No DOM globals are provided at all, so any accidental browser
 * dependency fails here instead of on a device.
 *
 *   node scripts/android-host-check.mjs
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const bundlePath = join(root, 'examples/mall/android-assets/android.js');
const code = readFileSync(bundlePath, 'utf8');

const calls = { commit: [], effect: [], tokens: [], log: [] };

// This is the shape Kotlin must expose. Everything is a string on the way out
// and a string on the way in, because a JNI boundary should not be inventing
// object graphs.
const sandbox = {
  __omniNative: {
    commit: (json) => calls.commit.push(JSON.parse(json)),
    effect: (json) => calls.effect.push(JSON.parse(json)),
    tokens: (json) => calls.tokens.push(JSON.parse(json)),
    log: (level, message) => calls.log.push([level, message]),
  },
  JSON,
  Math,
  Date,
  Object,
  Array,
  String,
  Number,
  Boolean,
  Error,
  console: { log: () => {}, warn: () => {}, error: () => {} },
  setTimeout: () => 0,
  clearTimeout: () => {},
  setInterval: () => 0,
  clearInterval: () => {},
};

let failures = 0;
const check = (name, ok, detail) => {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail === undefined ? '' : `  ${detail}`}`);
};

const context = vm.createContext(sandbox);

try {
  vm.runInContext(code, context, { filename: 'android.js', timeout: 5000 });
  check('bundle evaluates without DOM', true);
} catch (error) {
  check('bundle evaluates without DOM', false, error.message);
  process.exit(1);
}

check('no document global was touched', typeof sandbox.document === 'undefined');
check('token table sent once', calls.tokens.length === 1, `count=${calls.tokens.length}`);
check('first frame committed', calls.commit.length === 1, `count=${calls.commit.length}`);
check('boot log emitted', calls.log.length >= 1, JSON.stringify(calls.log[0]));

const host = sandbox.__omniHost ?? context.__omniHost;
check('__omniHost is reachable from the sandbox', !!host);
check(
  '__omniHost exposes the four entry points',
  !!host && ['dispatch', 'setViewport', 'setScheme', 'setRange'].every((k) => typeof host[k] === 'function'),
);

// --- the token payload must be render-ready ------------------------------
const tokens = calls.tokens[0] ?? {};
const anyColor = Object.entries(tokens.color ?? {})[0];
check(
  'tokens carry light/dark colour pairs',
  !!anyColor && !!anyColor[1].light && !!anyColor[1].dark,
  anyColor?.[0],
);
check('colour keys keep their hyphenated names', 'bg-page' in (tokens.color ?? {}), Object.keys(tokens.color ?? {}).slice(0, 3).join(','));
check('font styles resolved to numbers', typeof Object.values(tokens.font ?? {})[0]?.size === 'number',
  JSON.stringify(Object.entries(tokens.font ?? {})[0]));

// --- frame shape ---------------------------------------------------------
const frame = calls.commit[0].frame;
check('frame has a root', !!frame.root);
const text = JSON.stringify(frame);
check('no resolved pixels in the frame', !/"width":\s*\d|"height":\s*\d|"x":\s*\d/.test(text));

const kinds = new Set();
const walk = (node) => {
  if (!node || typeof node !== 'object') return;
  if (typeof node.kind === 'string') kinds.add(node.kind);
  for (const child of node.children ?? []) walk(child);
  for (const row of node.rows ?? []) walk(row.element ?? row);
};
walk(frame.root);
check('frame uses known element kinds', kinds.size > 0, [...kinds].join(','));

// --- drive the app from "Kotlin" ----------------------------------------
host.setViewport(390, 844);
host.dispatch(JSON.stringify({ kind: 'change', id: 'phone', value: '13800138000' }));
host.dispatch(JSON.stringify({ kind: 'action', id: 'submit' }));
const hall = calls.commit[calls.commit.length - 1];
check('dispatch from native reaches the page stack', hall.page === 'hall', hall.page);
check('commit count grew', calls.commit.length > 1, `count=${calls.commit.length}`);

let rowCount = 0;
walk(hall.frame.root);
const findList = (node) => {
  if (!node || typeof node !== 'object') return;
  if (node.kind === 'lazyList') rowCount = (node.rows ?? []).length;
  for (const child of node.children ?? []) findList(child);
};
findList(hall.frame.root);
check('lazy list ships a row window', rowCount > 0, `rows=${rowCount}`);

// A native scroller reports what it can see; the window must follow.
const beforeRange = JSON.stringify(calls.commit[calls.commit.length - 1].frame.root);
host.setRange(JSON.stringify({ id: 'feed', range: { first: 2, last: 5 }, count: 8 }));
const afterRange = JSON.stringify(calls.commit[calls.commit.length - 1].frame.root);
check('range report re-windows the list', beforeRange !== afterRange);

// --- effects -------------------------------------------------------------
host.dispatch(JSON.stringify({ kind: 'action', id: 'create' }));
check('pushing a page commits', calls.commit[calls.commit.length - 1].page === 'create');

console.log(`\ncommits=${calls.commit.length}  effects=${calls.effect.length}  frameKB=${(Buffer.byteLength(JSON.stringify(hall.frame)) / 1024).toFixed(1)}`);
console.log(failures === 0 ? '\nandroid host contract satisfied' : `\n${failures} check(s) FAILED`);
process.exit(failures === 0 ? 0 : 1);
