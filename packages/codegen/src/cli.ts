import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import vm from 'node:vm';
import { ELEMENT_SCHEMA, ELEMENT_KINDS } from '../../core/src/schema.js';
import { bundle } from './bundle.js';

interface AppConfig {
  entry?: string;
  theme?: string;
  global?: string;
  alias?: Record<string, string>;
  outDir?: string;
}

const DEFAULT_ALIAS: Record<string, string> = {
  '@omniui/core': 'packages/core/src/index.ts',
  '@omniui/web': 'packages/web/src/index.ts',
};

function readConfig(appDir: string, configName = 'omniui.config.json'): AppConfig {
  const path = join(appDir, configName);
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as AppConfig;
  } catch {
    return {};
  }
}

function kb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function extractTokens(entry: string, alias: Record<string, string>): unknown {
  const result = bundle({ entry, alias, globalName: '__omniTheme' });
  const sandbox: Record<string, unknown> = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    globalThis: undefined as unknown,
  };
  sandbox['globalThis'] = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(result.code, sandbox, { filename: 'omniui-theme.js' });
  const module = sandbox['__omniTheme'] as { tokens?: unknown } | undefined;
  if (!module || module.tokens === undefined) {
    throw new Error(`${entry} must export \`tokens\` (the result of defineTokens())`);
  }
  return module.tokens;
}

function main(): void {
  const target = process.argv[2];
  if (!target) {
    console.error('usage: omniui <app-dir> [--config omniui.config.json] [--name app.js]');
    process.exit(1);
  }

  const flags = process.argv.slice(3);
  const flag = (name: string): string | undefined => {
    const index = flags.indexOf(name);
    return index >= 0 ? flags[index + 1] : undefined;
  };

  const root = process.cwd();
  const appDir = resolve(root, target);
  const config = readConfig(appDir, flag('--config') ?? 'omniui.config.json');
  const alias = { ...DEFAULT_ALIAS, ...(config.alias ?? {}) };
  const entry = resolve(appDir, config.entry ?? 'src/app.ts');
  const outDir = resolve(appDir, config.outDir ?? '.');
  const outName = flag('--name') ?? 'app.js';
  mkdirSync(outDir, { recursive: true });

  const started = Date.now();
  const result = bundle({ entry, alias, globalName: config.global ?? 'OmniUIApp' });
  const outFile = join(outDir, outName);
  writeFileSync(outFile, result.code, 'utf8');
  const elapsed = Date.now() - started;

  console.log(`✓ ${target} → ${outName}  ${kb(result.bytes)}  (${result.modules.length} modules, ${elapsed} ms)`);
  for (const module of result.modules) console.log(`    ${module}`);

  if (config.theme) {
    const themePath = resolve(appDir, config.theme);
    const tokens = extractTokens(themePath, alias);
    const tokenFile = join(outDir, 'tokens.json');
    writeFileSync(tokenFile, `${JSON.stringify(tokens, null, 2)}\n`, 'utf8');
    const counts = Object.entries(tokens as Record<string, Record<string, unknown>>)
      .map(([group, value]) => `${group}:${Object.keys(value).length}`)
      .join(' ');
    console.log(`✓ tokens.json  ${counts}`);
  }

  const schemaFile = join(outDir, 'schema.json');
  writeFileSync(
    schemaFile,
    `${JSON.stringify({ version: 1, kinds: ELEMENT_SCHEMA }, null, 2)}\n`,
    'utf8',
  );
  console.log(`✓ schema.json  ${ELEMENT_KINDS.length} kinds`);

  if (result.bytes > 400 * 1024) {
    console.warn(
      `! bundle is ${kb(result.bytes)} — a QuickJS frame budget is usually 256 KB of payload; check for accidental large imports`,
    );
  }
}

main();
