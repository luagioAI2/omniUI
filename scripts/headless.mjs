/**
 * Headless harness for the platform-neutral boot path.
 *
 * Runs `examples/mall`'s pages inside Node with nothing but an `AppHost` — no
 * DOM, no browser. This is the same contract the Android host has to satisfy,
 * so anything that breaks here would break on device too, and it costs a
 * second to run instead of a Gradle build.
 *
 *   node scripts/headless.mjs
 */
import { register } from 'node:module';

// Reuse the unit-test resolve hook so `@omniui/*` points at compiled output.
register(new URL('../tests/resolve-hooks.mjs', import.meta.url).href, import.meta.url);

const { boot } = await import('../build/examples/mall/src/boot.js');

const commits = [];
const host = {
  commit(update) {
    commits.push(update);
  },
};

const app = boot({ host, initial: 'login' });

const last = () => commits[commits.length - 1];
const count = (node, kind) =>
  node.kind === kind ? 1 + kids(node).reduce((n, c) => n + count(c, kind), 0) : kids(node).reduce((n, c) => n + count(c, kind), 0);
const kids = (node) => (Array.isArray(node.children) ? node.children : []);
const walk = (node, fn) => {
  fn(node);
  for (const child of kids(node)) walk(child, fn);
};

let failures = 0;
const check = (name, ok, detail) => {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail === undefined ? '' : `  ${detail}`}`);
};

// --- boot ---------------------------------------------------------------
const first = last();
check('boot commits once', commits.length === 1, `commits=${commits.length}`);
check('page is login', first.page === 'login', first.page);
check('frame has a root', !!first.frame.root);
const bootNodes = count(first.frame.root, 'stack') + count(first.frame.root, 'text');
check('frame is a tree, not a dump', bootNodes > 0, `nodes=${bootNodes}`);
check('no pixel literals in the frame', !/"width":\d|"height":\d|"x":\d|"y":\d/.test(JSON.stringify(first.frame)));

// --- interaction --------------------------------------------------------
app.dispatch({ kind: 'action', id: 'submit' });
check('bad phone blocks navigation', last().page === 'login', last().page);

app.dispatch({ kind: 'change', id: 'phone', value: '13800138000' });
app.dispatch({ kind: 'action', id: 'submit' });
check('valid phone reaches hall', last().page === 'hall', last().page);
// A single dispatch can commit more than once; what matters is that the host
// was told about the page change, so look across the commits since login.
check(
  'pageChanged reported',
  commits.slice(-2).some((c) => c.page === 'hall' && c.pageChanged),
);

// --- virtual list -------------------------------------------------------
app.setViewport(390, 844);
const rows = count(last().frame.root, 'lazyList');
check('hall has one lazy list', rows === 1, `count=${rows}`);

let rowElements = 0;
walk(last().frame.root, (node) => {
  if (node.kind === 'lazyList') rowElements += (node.rows ?? []).length;
});
check('list ships a bounded row window', rowElements > 0 && rowElements <= 12, `rows=${rowElements}`);

// Report a range the way a native scroller would and confirm the window moves.
let sawRange = false;
const before = JSON.stringify(last().frame.root);
app.dispatch({ kind: 'range', id: 'feed', range: { first: 2, last: 5 } });
sawRange = JSON.stringify(last().frame.root) !== before;
check('range event changes the committed window', sawRange);

// --- back ---------------------------------------------------------------
app.push('create');
check('push commits create', last().page === 'create', last().page);
app.dispatch({ kind: 'back' });
check('back pops to hall', last().page === 'hall', last().page);

// --- output size --------------------------------------------------------
const bytes = Buffer.byteLength(JSON.stringify(first.frame));
console.log(`\nframe bytes: ${bytes}  commits: ${commits.length}`);
console.log(failures === 0 ? '\nall headless checks passed' : `\n${failures} check(s) FAILED`);
process.exit(failures === 0 ? 0 : 1);
