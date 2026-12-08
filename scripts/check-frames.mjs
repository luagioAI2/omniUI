/**
 * Validates every frame the real app produces, in strict token mode.
 *
 * The unit tests prove `validateTree` works on constructed trees. This proves the
 * *app* passes it — which is a different claim, and the one that matters when an
 * AI edits a page. Without this, a raw pixel added to a page would ship green
 * because the unit tests never build that page.
 *
 *   node scripts/check-frames.mjs
 *
 * Exits non-zero on the first frame with issues, printing the node path.
 */
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';

register(new URL('../tests/resolve-hooks.mjs', import.meta.url).href, import.meta.url);

const { boot } = await import(new URL('../build/examples/mall/src/boot.js', import.meta.url).href);
const { validateTree, formatIssues } = await import(
  new URL('../build/packages/core/src/validate.js', import.meta.url).href
);

/**
 * Drives the app through its pages and every interaction that changes layout.
 *
 * Deliberately not exhaustive: the goal is to hit each page at least once and the
 * states that reshape a frame (filtering, generating, going back), because a
 * validation error usually lives in the branch nobody looked at.
 */
const commits = [];
const app = boot({ host: { commit: (update) => commits.push(update) }, initial: 'login' });

const script = [
  () => app.setViewport(390, 844),
  () => app.dispatch({ kind: 'action', id: 'submit' }), // blocked: no phone yet
  () => app.dispatch({ kind: 'change', id: 'phone', value: '13800138000' }),
  () => app.dispatch({ kind: 'action', id: 'submit' }),
  () => app.dispatch({ kind: 'range', id: 'feed', range: { first: 0, last: 6 }, count: 8 }),
  () => app.dispatch({ kind: 'action', id: 'cat:digital' }),
  () => app.dispatch({ kind: 'action', id: 'cat:all' }),
  () => app.dispatch({ kind: 'action', id: 'create' }),
  () => app.dispatch({ kind: 'change', id: 'prompt', value: '测试' }),
  () => app.dispatch({ kind: 'action', id: 'style:ink' }),
  () => app.dispatch({ kind: 'action', id: 'generate' }),
  () => app.dispatch({ kind: 'timer', id: 'generate' }),
  () => app.dispatch({ kind: 'back' }),
];

for (const step of script) {
  try {
    step();
  } catch (error) {
    console.error(`driver step threw: ${error.message}`);
    process.exit(1);
  }
}

let failures = 0;
const seenPages = new Set();

commits.forEach((commit, index) => {
  seenPages.add(commit.page);
  const issues = validateTree(commit.frame.root);
  if (issues.length === 0) return;
  failures++;
  console.error(`frame ${index} (${commit.page}) — ${issues.length} issue(s)`);
  console.error(formatIssues(issues));
});

const pages = [...seenPages].join(', ');
if (failures === 0) {
  console.log(`ok    ${commits.length} frames across ${seenPages.size} pages (${pages}) — no issues`);
  process.exit(0);
}
console.error('');
console.error(`${failures} of ${commits.length} frames are invalid`);
process.exit(1);
