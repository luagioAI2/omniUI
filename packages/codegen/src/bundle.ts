import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import ts from 'typescript';

/**
 * A tiny bundler built on the TypeScript compiler.
 *
 * Why not esbuild/rollup: the whole point of this framework is that the logic
 * layer is one small bundle of plain TypeScript. Pulling a native binary in as
 * a build dependency makes `npm i` fragile on CI and on Windows, and we would
 * use maybe 5% of it. Transpiling with `ts.transpileModule` and rewriting
 * `require` calls to numeric ids is ~100 lines and has no binary.
 *
 * Supported: relative imports, bare imports via `alias`, `export *`,
 * `export { x } from`, default and namespace imports, circular imports
 * (CommonJS semantics).
 * Not supported: dynamic `import()`, JSON modules, CSS imports.
 */

export interface BundleOptions {
  /** Entry file, absolute or relative to cwd. */
  entry: string;
  /** Map a bare specifier prefix to a file or directory. */
  alias?: Record<string, string>;
  /** Attach the entry's exports to `globalThis[globalName]`. */
  globalName?: string;
  /** Modules to leave out of the bundle, resolved at runtime. */
  external?: string[];
}

export interface BundleResult {
  code: string;
  /** Module paths in id order, for the build report. */
  modules: string[];
  bytes: number;
}

const RESOLVE_SUFFIXES = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];

function normalize(path: string): string {
  return path.replace(/\\/g, '/');
}

function isFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile();
}

function tryResolveFile(base: string): string | null {
  const withoutJs = base.replace(/\.js$/, '');
  for (const suffix of RESOLVE_SUFFIXES) {
    const candidate = withoutJs + suffix;
    if (isFile(candidate)) return candidate;
  }
  return null;
}

function readPackageEntry(packageDir: string): string | null {
  const manifestPath = join(packageDir, 'package.json');
  if (!isFile(manifestPath)) return null;
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      module?: string;
      main?: string;
      exports?: string | { '.': string | { import?: string; default?: string } };
    };
    const fromExports =
      typeof manifest.exports === 'string'
        ? manifest.exports
        : manifest.exports?.['.'] !== undefined
          ? typeof manifest.exports['.' ] === 'string'
            ? manifest.exports['.']
            : (manifest.exports['.'].import ?? manifest.exports['.'].default)
          : undefined;
    const entry = fromExports ?? manifest.module ?? manifest.main;
    if (!entry) return null;
    return tryResolveFile(join(packageDir, entry));
  } catch {
    return null;
  }
}

export class ModuleResolver {
  constructor(
    private readonly alias: Record<string, string>,
    private readonly root: string,
  ) {}

  resolve(specifier: string, fromFile: string): string {
    if (specifier.startsWith('.')) {
      const base = resolve(dirname(fromFile), specifier);
      const found = tryResolveFile(base);
      if (found) return found;
      throw new Error(`cannot resolve "${specifier}" from ${normalize(relative(this.root, fromFile))}`);
    }

    if (specifier.startsWith('node:') || specifier.startsWith('http')) {
      throw new Error(`"${specifier}" cannot be bundled (imported from ${normalize(fromFile)})`);
    }

    for (const [key, target] of Object.entries(this.alias)) {
      if (specifier === key || specifier.startsWith(`${key}/`)) {
        const rest = specifier.slice(key.length);
        const base = resolve(this.root, target + rest);
        const found = tryResolveFile(base) ?? tryResolveFile(join(base, 'index.ts'));
        if (found) return found;
        throw new Error(`alias "${key}" points at ${target}, but "${specifier}" was not found there`);
      }
    }

    const inNodeModules = join(this.root, 'node_modules', specifier);
    const packageEntry = readPackageEntry(inNodeModules);
    if (packageEntry) return packageEntry;

    throw new Error(
      `cannot resolve package "${specifier}". Add an alias for it in omniui.config.json:\n` +
        `  "alias": { "${specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/')}": "node_modules/..." }`,
    );
  }
}

const REQUIRE_RE = /require\(\s*["']([^"']+)["']\s*\)/g;

interface ModuleRecord {
  file: string;
  code: string;
  /** specifier -> resolved absolute path */
  resolved: Map<string, string>;
}

export function bundle(options: BundleOptions): BundleResult {
  const root = process.cwd();
  const entry = isAbsolute(options.entry) ? options.entry : resolve(root, options.entry);
  const resolver = new ModuleResolver(options.alias ?? {}, root);
  const external = new Set(options.external ?? []);

  const compilerOptions: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.CommonJS,
    esModuleInterop: true,
    allowJs: false,
    removeComments: false,
    importHelpers: false,
    sourceMap: false,
    inlineSourceMap: false,
  };

  const order: string[] = [];
  const records = new Map<string, ModuleRecord>();
  const queue: string[] = [entry];

  // Phase 1: discover and transpile every module reachable from the entry.
  while (queue.length > 0) {
    const file = queue.shift()!;
    if (records.has(file)) continue;

    const source = readFileSync(file, 'utf8');
    const output = ts.transpileModule(source, {
      compilerOptions,
      fileName: file,
      reportDiagnostics: true,
    });

    const fatal = (output.diagnostics ?? []).filter((d) => d.category === ts.DiagnosticCategory.Error);
    if (fatal.length > 0) {
      const messages = fatal.map((d) => {
        const text = ts.flattenDiagnosticMessageText(d.messageText, '\n');
        return `  ${normalize(relative(root, file))}: ${text}`;
      });
      throw new Error(`TypeScript failed:\n${messages.join('\n')}`);
    }

    const resolved = new Map<string, string>();
    for (const match of output.outputText.matchAll(REQUIRE_RE)) {
      const specifier = match[1]!;
      if (external.has(specifier)) continue;
      if (resolved.has(specifier)) continue;
      const target = resolver.resolve(specifier, file);
      resolved.set(specifier, target);
      if (!records.has(target)) queue.push(target);
    }

    records.set(file, { file, code: output.outputText, resolved });
    order.push(file);
  }

  const ids = new Map<string, number>();
  order.forEach((file, index) => ids.set(file, index));

  // Phase 2: rewrite every require to a numeric module id.
  const modulesCode = order.map((file) => {
    const record = records.get(file)!;
    return record.code.replace(REQUIRE_RE, (match, specifier: string) => {
      if (external.has(specifier)) return match;
      const target = record.resolved.get(specifier);
      if (!target) return match;
      const id = ids.get(target);
      if (id === undefined) throw new Error(`internal: module ${target} was not registered`);
      return `require(${id})`;
    });
  });

  const moduleTable = modulesCode
    .map((code, id) => `${id}: function(module, exports, require){\n${code}\n}`)
    .join(',\n');

  const globalAssignment = options.globalName
    ? `\ntry { globalThis[${JSON.stringify(options.globalName)}] = __require(0); } catch (e) {}`
    : '';

  const code = `(function(){
"use strict";
var __modules = {
${moduleTable}
};
var __cache = {};
function __require(id){
  var cached = __cache[id];
  if (cached) return cached.exports;
  var module = { exports: {} };
  __cache[id] = module;
  __modules[id](module, module.exports, __require);
  return module.exports;
}
__require(0);${globalAssignment}
})();`;

  return {
    code,
    modules: order.map((file) => normalize(relative(root, file))),
    bytes: Buffer.byteLength(code, 'utf8'),
  };
}
