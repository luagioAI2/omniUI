#!/usr/bin/env node
/**
 * `omniui` command shim.
 *
 * The CLI is TypeScript, like the rest of the framework, so it runs from the
 * compiled output rather than from source. This shim exists so `bin` in
 * package.json points at a real file instead of a `.js` that never existed.
 *
 *   npm run build:check && npx omniui examples/mall
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const compiled = join(here, '..', '..', '..', 'build', 'packages', 'codegen', 'src', 'cli.js');

if (!existsSync(compiled)) {
  console.error('omniui: the framework is not compiled yet — run `npm run build:check` first.');
  process.exit(1);
}

await import(pathToFileURL(compiled).href);
