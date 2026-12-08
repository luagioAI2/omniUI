/**
 * Registers the `@omniui/*` resolver before the test runner loads anything.
 * Used as `node --import ./tests/register.mjs --test build/tests/unit`.
 */
import { register } from 'node:module';

register('./resolve-hooks.mjs', import.meta.url);
