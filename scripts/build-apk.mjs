/**
 * Builds the demo APK.
 *
 *   node scripts/build-apk.mjs                 # debug, arm64 + x86_64
 *   node scripts/build-apk.mjs --abi x86_64    # emulator only
 *   node scripts/build-apk.mjs --release       # signed with the debug key
 *
 * Three things have to be true before Gradle runs, and each one fails with a
 * message that says what to do rather than a stack trace:
 *
 *   1. the JS bundle exists (built here if not)
 *   2. an NDK is installed (the QuickJS bridge is C)
 *   3. JAVA_HOME points at a JDK the Gradle plugin accepts
 *
 * It prints the output path on success so the file can be handed straight to a
 * device.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('..', import.meta.url)));
const androidDir = join(root, 'examples/mall/android');

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};

const release = flag('release');
const abi = value('abi', 'arm64-v8a,x86_64');

const log = (message) => console.log(message);
const fail = (message, hint) => {
  console.error(`\n✗ ${message}`);
  if (hint) console.error(`\n${hint}\n`);
  process.exit(1);
};

// --- 1. environment -------------------------------------------------------

const sdkDir = process.env['ANDROID_HOME']
  ?? process.env['ANDROID_SDK_ROOT']
  ?? join(process.env['LOCALAPPDATA'] ?? '', 'Android/Sdk');

if (!existsSync(sdkDir)) {
  fail(`Android SDK not found at ${sdkDir}`, 'Set ANDROID_HOME to your SDK directory.');
}

const ndkRoot = join(sdkDir, 'ndk');
const ndkVersion = existsSync(ndkRoot)
  ? readdirSync(ndkRoot).filter((name) => statSync(join(ndkRoot, name)).isDirectory()).sort().pop()
  : undefined;

if (!ndkVersion) {
  fail(
    'No NDK installed — the QuickJS bridge is C and cannot be cross-compiled without it.',
    [
      'Install one with:',
      `  "${join(sdkDir, 'cmdline-tools/latest/bin/sdkmanager.bat')}" --sdk_root="${sdkDir}" "ndk;27.2.12479018"`,
      '',
      'Or unzip an NDK into ' + ndkRoot,
    ].join('\n'),
  );
}

let javaHome = process.env['JAVA_HOME'];
if (!javaHome || !existsSync(javaHome)) {
  // Fall back to the JDK bundled next to the SDK, which is how this machine is set up.
  const candidates = [
    join(sdkDir, '../../android-sdk/jdk21'),
    'C:/Program Files/Eclipse Adoptium/jdk-21.0.13.9-hotspot',
  ];
  javaHome = candidates.find((path) => existsSync(join(path, 'bin/java.exe'))) ?? javaHome;
}
if (!javaHome || !existsSync(javaHome)) {
  fail('No JDK found.', 'Set JAVA_HOME to a JDK 17 or newer (21 is what this project builds with).');
}

log(`sdk     ${sdkDir}`);
log(`ndk     ${ndkVersion}`);
log(`java    ${javaHome}`);
log(`abi     ${abi}`);

// --- 2. bundle ------------------------------------------------------------

const bundle = join(root, 'examples/mall/android-assets/android.js');
if (!existsSync(bundle)) {
  log('\nbuilding the JS bundle (missing)…');
  try {
    execFileSync('node', ['build/packages/codegen/src/cli.js', 'examples/mall', '--config', 'omniui.android.json', '--name', 'android.js'], {
      cwd: root,
      stdio: 'inherit',
    });
  } catch {
    fail('The JS bundle could not be built.', 'Run `npm run build:check && npm run build:example` first.');
  }
}
if (!existsSync(bundle)) {
  fail(`Expected a bundle at ${bundle}`, 'Run `npm run build:android` at the repo root.');
}

// --- 3. gradle ------------------------------------------------------------

/*
 * `ndkVersion` is passed explicitly rather than relying on AGP's default. When it
 * is unset, AGP picks the newest installed NDK, which makes a build depend on
 * whatever happens to be on the machine.
 */
const tasks = [
  `:app:assemble${release ? 'Release' : 'Debug'}`,
  '-PndkVersion=' + ndkVersion,
  '-Pabi=' + abi,
  '--no-daemon',
  '--console=plain',
];

log(`\n./gradlew ${tasks.join(' ')}\n`);

const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';

/*
 * The Gradle wrapper was found to be silent under `spawnSync(..., {shell: true})`
 * from Git Bash: no process started, no output, no error — the build just sat
 * there. Invoking it through `cmd.exe` explicitly is what works here, so the
 * script does that rather than leaving a hang for the next person to debug.
 */
const command = process.platform === 'win32' ? 'cmd.exe' : gradlew;
const commandArgs = process.platform === 'win32'
  ? ['/d', '/s', '/c', 'gradlew.bat', ...tasks]
  : tasks;

const result = spawnSync(command, commandArgs, {
  cwd: androidDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    JAVA_HOME: javaHome,
    ANDROID_HOME: sdkDir,
    ANDROID_SDK_ROOT: sdkDir,
  },
});

if (result.status !== 0) {
  fail(`Gradle exited with ${result.status ?? 'a signal'}.`, 'The full log is above.');
}

// --- 4. report ------------------------------------------------------------

const apkDir = join(androidDir, 'app/build/outputs/apk', release ? 'release' : 'debug');
if (!existsSync(apkDir)) fail(`No APK directory at ${apkDir}`);
const apk = readdirSync(apkDir).find((name) => name.endsWith('.apk'));
if (!apk) fail(`No .apk in ${apkDir}`);

const built = join(apkDir, apk);
const sizeMb = (statSync(built).size / 1024 / 1024).toFixed(1);

// A copy next to the other build products, named so it is obvious which build it is.
const dist = join(root, 'build/apk');
mkdirSync(dist, { recursive: true });
const named = `omniui-mall-${release ? 'release' : 'debug'}-${abi.replace(/,/g, '+')}.apk`;
copyFileSync(built, join(dist, named));

log('');
log(`✓ ${named}  ${sizeMb} MB`);
log(`  ${join(dist, named)}`);
log('');
log('Install with:');
log(`  adb install -r "${join(dist, named)}"`);
