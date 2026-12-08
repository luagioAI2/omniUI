import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import vm from 'node:vm';

import { bundle } from '@omniui/codegen/bundle';

/**
 * Integration test for the zero-dependency bundler.
 *
 * The promise being tested is not "it produces a string" but "the string runs
 * and exports the right values". So every case evaluates the output in a fresh
 * `vm` context instead of pattern-matching the source.
 */
let dir = '';

const write = (name: string, source: string): string => {
  const path = join(dir, name);
  writeFileSync(path, source, 'utf8');
  return path;
};

/** Evaluate a bundle and return whatever it attached to globalThis. */
const evaluate = (code: string, globalName: string): Record<string, unknown> => {
  const sandbox: Record<string, unknown> = {};
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return (sandbox[globalName] ?? {}) as Record<string, unknown>;
};

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'omniui-bundle-'));
  write('math.ts', 'export const add = (a: number, b: number): number => a + b;\n');
  write('strings.ts', "export const label = 'answer';\n");
  write(
    'index.ts',
    [
      "import { add } from './math';",
      "import { label } from '@app/strings';",
      'export const answer = add(40, 2);',
      'export const text = `${label}:${answer}`;',
    ].join('\n'),
  );

  // Circular pair: each module imports the other and reads it lazily.
  write(
    'cycle-a.ts',
    ["import { b } from './cycle-b';", "export const a = 'a';", 'export const both = (): string => a + b;'].join('\n'),
  );
  write(
    'cycle-b.ts',
    ["import { a } from './cycle-a';", "export const b = 'b';", 'export const both = (): string => a + b;'].join('\n'),
  );

  write('broken.ts', 'const x: number = ;\n');
  write('missing.ts', "import { nope } from 'left-pad';\nexport const x = nope;\n");
});

after(() => {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // A blocked cleanup must never fail the suite.
  }
});

describe('bundle', () => {
  it('collects relative and aliased modules into one runnable file', () => {
    const result = bundle({
      entry: join(dir, 'index.ts'),
      alias: { '@app': dir },
      globalName: 'Fixture',
    });

    assert.equal(result.modules.length, 3);
    assert.equal(result.bytes, Buffer.byteLength(result.code, 'utf8'));

    // Every specifier must be rewritten to a numeric id, or the output would
    // need a module loader at runtime.
    assert.equal(/require\(\s*["']\.\//.test(result.code), false);
    assert.equal(/require\(\s*["']@app\//.test(result.code), false);
    assert.match(result.code, /require\(\d+\)/);

    const exported = evaluate(result.code, 'Fixture');
    assert.equal(exported['answer'], 42);
    assert.equal(exported['text'], 'answer:42');
  });

  it('keeps the bundle free of import/export syntax', () => {
    const { code } = bundle({ entry: join(dir, 'index.ts'), alias: { '@app': dir } });
    assert.equal(/^\s*import\s/m.test(code), false);
    assert.equal(/^\s*export\s/m.test(code), false);
  });

  it('handles a circular import pair', () => {
    const result = bundle({ entry: join(dir, 'cycle-a.ts'), globalName: 'Cycle' });
    const exported = evaluate(result.code, 'Cycle');

    assert.equal(exported['a'], 'a');
    // `b` was resolved while `a` was still initialising; reading it lazily is
    // what makes CommonJS cycles work.
    assert.equal(typeof exported['both'], 'function');
    assert.equal((exported['both'] as () => string)(), 'ab');
  });

  it('reports a syntax error with the file name', () => {
    assert.throws(
      () => bundle({ entry: join(dir, 'broken.ts') }),
      /TypeScript failed:[\s\S]*broken\.ts/,
    );
  });

  it('explains how to fix an unresolvable package', () => {
    assert.throws(
      () => bundle({ entry: join(dir, 'missing.ts') }),
      /cannot resolve package "left-pad"[\s\S]*"alias"/,
    );
  });

  it('refuses to bundle node: builtins instead of emitting a broken require', () => {
    const path = write('needs-fs.ts', "import { readFileSync } from 'node:fs';\nexport const x = readFileSync;\n");
    assert.throws(() => bundle({ entry: path }), /cannot be bundled/);
  });

  it('leaves externals alone', () => {
    const path = write('external.ts', "import { readFileSync } from 'node:fs';\nexport const x = readFileSync;\n");
    const result = bundle({ entry: path, external: ['node:fs'] });
    assert.match(result.code, /require\(["']node:fs["']\)/);
  });
});
