/**
 * Headless browser runner for the end-to-end probe.
 *
 *   node tests/e2e/run.mjs [url]
 *
 * Launches Chrome with the DevTools protocol, navigates to the probe page and
 * waits until the page writes its results to <body data-probe>. Prints the
 * steps as JSON and exits non-zero if the probe reported a failure.
 *
 * Why not `--dump-dom`: it hangs on pages that keep a timer alive, and it
 * cannot report console errors.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const URL = process.argv[2] ?? 'http://127.0.0.1:4391/tests/e2e/mall-probe.html';
const PORT = Number(process.env.CDP_PORT ?? 9334);
const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function devtoolsUp() {
  try {
    const response = await fetch(`http://127.0.0.1:${PORT}/json/version`);
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Reuse an already-running Chrome when one is listening on the port (start it
 * with --remote-debugging-port). Only spawn when there is none, and kill the
 * whole process tree afterwards — otherwise Chrome outlives the runner and
 * keeps the parent shell's pipe open.
 */
async function ensureChrome() {
  if (await devtoolsUp()) return null;
  const chromePath = CHROME_CANDIDATES.find((path) => existsSync(path));
  if (!chromePath) throw new Error('Chrome not found. Start one with --remote-debugging-port or set CHROME_PATH.');
  const profile = mkdtempSync(join(tmpdir(), 'omni-e2e-'));
  const child = spawn(
    chromePath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--no-proxy-server',
      '--proxy-bypass-list=*',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${profile}`,
      '--window-size=500,900',
      'about:blank',
    ],
    { stdio: 'ignore', detached: false },
  );
  for (let i = 0; i < 100; i += 1) {
    if (await devtoolsUp()) return child;
    await sleep(100);
  }
  throw new Error('devtools endpoint did not come up');
}

function killTree(child) {
  if (!child || child.killed) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    child.kill('SIGKILL');
  }
}

async function main() {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const page = targets.find((target) => target.type === 'page');
  if (!page) throw new Error('no page target');

  const socket = new WebSocket(page.webSocketDebuggerUrl);
  const pending = new Map();
  const consoleLines = [];
  let nextId = 1;

  socket.addEventListener('message', (event) => {
    const raw = typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString('utf8');
    const message = JSON.parse(raw);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
      return;
    }
    if (message.method === 'Runtime.consoleAPICalled') {
      const text = (message.params.args ?? [])
        .map((arg) => arg.value ?? arg.description ?? arg.type)
        .join(' ');
      consoleLines.push(`${message.params.type}: ${text}`);
    }
    if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params.exceptionDetails;
      consoleLines.push(`exception: ${details.exception?.description ?? details.text}`);
    }
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${method} timed out`));
      }, 5000);
      pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      socket.send(JSON.stringify({ id, method, params }));
    });

  await new Promise((resolve) => socket.addEventListener('open', resolve));
  await send('Runtime.enable');
  await send('Page.enable');
  // Without this, a re-run may execute a cached copy of the probe script and
  // silently test the previous build.
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Page.navigate', { url: URL });

  // Navigating invalidates the execution context; the first evaluate on the
  // old context can hang. Every call is timed out and simply retried.
  const evaluate = async (expression) => {
    try {
      const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: false });
      return result.result?.value;
    } catch {
      return undefined;
    }
  };

  let payload;
  for (let i = 0; i < 300; i += 1) {
    payload = await evaluate('document.body && document.body.dataset.probe');
    if (payload) break;
    await sleep(100);
  }

  if (!payload) {
    console.error('probe did not finish. console output:');
    for (const line of consoleLines) console.error('  ' + line);
    throw new Error('probe timeout');
  }

  const steps = JSON.parse(payload);
  for (const step of steps) console.log(JSON.stringify(step));
  const failed = steps.find((step) => step.name === 'FAILED');
  if (consoleLines.length > 0) {
    console.error('--- console ---');
    for (const line of consoleLines) console.error('  ' + line);
  }
  socket.close();
  return failed ? 1 : 0;
}

const chrome = await ensureChrome().catch((error) => {
  console.error(error.message);
  process.exit(2);
});

main()
  .then((code) => {
    killTree(chrome);
    process.exit(code);
  })
  .catch((error) => {
    console.error(error.message);
    killTree(chrome);
    process.exit(1);
  });
