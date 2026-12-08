/**
 * Screenshot helper.
 *
 *   node tests/e2e/shot.mjs login  docs/v2-login.png
 *   node tests/e2e/shot.mjs hall   docs/v2-hall.png
 *   node tests/e2e/shot.mjs create docs/v2-create.png
 *
 * Requires a Chrome with --remote-debugging-port (see run.mjs).
 */
import { writeFileSync } from 'node:fs';

const screen = process.argv[2] ?? 'login';
const out = process.argv[3] ?? `docs/v2-${screen}.png`;
const port = Number(process.env.CDP_PORT ?? 9335);
const base = process.env.BASE_URL ?? 'http://127.0.0.1:4391';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const target = list.find((entry) => entry.type === 'page');
const ws = new WebSocket(target.webSocketDebuggerUrl);
const pending = new Map();
let id = 1;

ws.addEventListener('message', (event) => {
  const raw = typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString('utf8');
  const message = JSON.parse(raw);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  }
});

const send = (method, params = {}) =>
  new Promise((resolve) => {
    const next = id++;
    pending.set(next, resolve);
    ws.send(JSON.stringify({ id: next, method, params }));
    setTimeout(() => {
      if (pending.has(next)) {
        pending.delete(next);
        resolve({ timeout: true });
      }
    }, 6000);
  });

await new Promise((resolve) => ws.addEventListener('open', resolve));
await send('Runtime.enable');
await send('Page.enable');
await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Emulation.setDeviceMetricsOverride', {
  width: 390,
  height: 844,
  deviceScaleFactor: 2,
  mobile: true,
});

const evaluate = async (expression) => {
  const response = await send('Runtime.evaluate', { expression, returnByValue: true });
  return response.result?.result?.value;
};

await send('Page.navigate', { url: `${base}/examples/mall/index.html` });
await sleep(1200);

if (screen !== 'login') {
  await evaluate(`(()=>{const i=document.querySelector('input[data-omni-id=phone]');i.focus();i.value='13800001111';i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('[data-omni-action=submit]').click();})()`);
  await sleep(700);
}

if (screen === 'create') {
  await evaluate(`document.querySelector('[data-omni-action="create"]').click()`);
  await sleep(700);
}

if (screen === 'create-result') {
  await evaluate(`document.querySelector('[data-omni-action="create"]').click()`);
  await sleep(500);
  await evaluate(`document.querySelector('[data-omni-action=generate]').click()`);
  await sleep(1500);
}

const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
if (!shot.result?.data) {
  console.error('screenshot failed', JSON.stringify(shot).slice(0, 200));
  process.exit(1);
}
writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
console.log(`✓ ${out}`);
ws.close();
process.exit(0);
