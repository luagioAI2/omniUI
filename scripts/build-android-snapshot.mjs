/**
 * Compiles the Android snapshot runner for the JVM.
 *
 * The cross-platform consistency check needs the *real* Kotlin parser — not a
 * JavaScript re-implementation of it — or it would be comparing the model to
 * itself. This builds just the files that renderer-side parsing needs (no
 * Android UI classes), so it runs on any machine with a JDK and kotlinc, and
 * fails with a clear message when either is missing instead of silently skipping
 * the comparison.
 *
 *   node scripts/build-android-snapshot.mjs
 *
 * Output: build/android-snapshot/  (classes + the jars they need)
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('..', import.meta.url)));
const outDir = join(root, 'build/android-snapshot');

/** Files that parse frames and tokens. Deliberately excludes anything Android UI. */
const SOURCES = [
  'packages/android/src/main/kotlin/dev/omniui/render/ColorParser.kt',
  'packages/android/src/main/kotlin/dev/omniui/render/TokenTable.kt',
  'packages/android/src/main/kotlin/dev/omniui/render/Frame.kt',
  'packages/android/src/main/kotlin/dev/omniui/render/Snapshot.kt',
  'packages/android/src/main/kotlin/dev/omniui/render/SnapshotRunner.kt',
];

function findKotlinc() {
  if (process.env['KOTLINC']) return process.env['KOTLINC'];
  const candidates = [
    join(root, 'node_modules/.bin/kotlinc'),
    'kotlinc',
  ];
  for (const candidate of candidates) {
    try {
      execFileSync(candidate, ['-version'], { stdio: 'ignore' });
      return candidate;
    } catch {
      // Try the next one.
    }
  }
  return null;
}

/**
 * Locates the two jars the runner needs.
 *
 * `org.json` ships with Android but not with a desktop JVM, so it has to be an
 * explicit dependency of the check. `KOTLIN_HOME` covers the common install
 * layout; otherwise we look next to the compiler binary.
 */
function findJars(kotlinc) {
  const jars = [];
  const kotlinHome = process.env['KOTLIN_HOME'];
  const stdlibCandidates = [
    kotlinHome && join(kotlinHome, 'lib/kotlin-stdlib.jar'),
    kotlinc && join(kotlinc, '..', 'lib/kotlin-stdlib.jar'),
  ].filter(Boolean);
  const stdlib = stdlibCandidates.find((path) => existsSync(path));
  if (stdlib) jars.push(stdlib);

  const jsonCandidates = [
    process.env['OMNI_JSON_JAR'],
    join(root, 'node_modules/org-json/org/json/json.jar'),
  ].filter(Boolean);
  const json = jsonCandidates.find((path) => existsSync(path));
  if (json) jars.push(json);

  return { jars, stdlib, json };
}

const kotlinc = findKotlinc();
if (!kotlinc) {
  console.error('kotlinc not found.');
  console.error('');
  console.error('The cross-platform check compiles the real Kotlin frame parser, so it needs a');
  console.error('Kotlin compiler. Either install one and put it on PATH, or set KOTLINC to its');
  console.error('full path. Example:');
  console.error('');
  console.error('  curl -L -o kotlin.zip https://github.com/JetBrains/kotlin/releases/download/v2.1.20/kotlin-compiler-2.1.20.zip');
  console.error('  unzip kotlin.zip');
  console.error('  KOTLINC=$PWD/kotlinc/bin/kotlinc KOTLIN_HOME=$PWD/kotlinc npm run check:consistency');
  process.exit(2);
}

const { jars, stdlib, json } = findJars(kotlinc);
if (!stdlib) {
  console.error('kotlin-stdlib.jar not found. Set KOTLIN_HOME to your Kotlin installation.');
  process.exit(2);
}
if (!json) {
  console.error('org.json not found. Set OMNI_JSON_JAR to a jar providing org.json.JSONObject.');
  console.error('  curl -L -o json.jar https://repo1.maven.org/maven2/org/json/json/20240303/json-20240303.jar');
  process.exit(2);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const sources = SOURCES.map((relative) => join(root, relative));
for (const source of sources) {
  if (!existsSync(source)) {
    console.error(`missing source: ${source}`);
    process.exit(2);
  }
}

/*
 * The jars are passed as a single `-classpath` value, but on Windows the `;`
 * separator inside an argument reaches the .bat wrapper as a command separator.
 * Quoting the value keeps it one argument.
 */
const classpathArg = `"${jars.join(delimiter)}"`;

try {
  execFileSync(kotlinc, ['-classpath', classpathArg, '-d', outDir, ...sources], {
    stdio: 'inherit',
    // On Windows `kotlinc` is a .bat wrapper, which Node cannot spawn directly
    // without a shell.
    shell: process.platform === 'win32',
    windowsVerbatimArguments: true,
  });
} catch (error) {
  console.error(`kotlinc failed${error.status === undefined ? '' : ` (exit ${error.status})`}`);
  process.exit(1);
}

// Put the jars next to the classes so one directory is a complete classpath.
for (const jar of jars) cpSync(jar, join(outDir, jar.split(/[\\/]/).pop()));

const classes = readdirSync(outDir, { recursive: true }).filter((name) => String(name).endsWith('.class'));
console.log(`✓ build/android-snapshot  ${classes.length} classes, ${jars.length} jars`);
