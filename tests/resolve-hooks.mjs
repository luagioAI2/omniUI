/**
 * Module resolution hook for the test runner.
 *
 * The packages ship TypeScript sources (`main` points at `src/index.ts`), which
 * a bundler is expected to consume. Node cannot import `.ts`, so unit tests run
 * against the JavaScript that `tsc` already emitted into `build/`.
 *
 * `@omniui/core`      -> build/packages/core/src/index.js
 * `@omniui/web/lazy`  -> build/packages/web/src/lazy.js
 *
 * This is only needed by `npm test`. Application builds go through the codegen
 * bundler, which resolves the `@omniui/*` aliases itself.
 */
const ROOT = new URL('../build/', import.meta.url);
const SCOPED = /^@omniui\/([^/]+)(?:\/(.+))?$/;

export async function resolve(specifier, context, next) {
  const match = SCOPED.exec(specifier);
  if (match) {
    const [, pkg, sub] = match;
    const target = sub ? `packages/${pkg}/src/${sub}.js` : `packages/${pkg}/src/index.js`;
    return { url: new URL(target, ROOT).href, shortCircuit: true };
  }
  return next(specifier, context);
}
