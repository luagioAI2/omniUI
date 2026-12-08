/**
 * Static file server for the examples.
 *
 *   npm run serve            # http://127.0.0.1:4391
 *   HOST=0.0.0.0 npm run serve   # same, reachable from a phone on the LAN
 *
 * Node only — no dependency, and no Python. The port is configurable with
 * PORT=... so two examples can run side by side.
 */
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT ?? 4391);
const host = process.env.HOST ?? '127.0.0.1';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

const server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? host}`);
  let pathname = decodeURIComponent(url.pathname);

  // Bare root has no page of its own; send it to the demo so `npm run serve`
  // followed by the printed URL actually shows something.
  if (pathname === '/') {
    response.writeHead(302, { location: '/examples/mall/index.html' }).end();
    return;
  }

  if (pathname.endsWith('/')) pathname += 'index.html';

  // Reject anything that escapes the repository root.
  const target = normalize(join(root, pathname));
  if (!target.startsWith(root)) {
    response.writeHead(403).end('forbidden');
    return;
  }

  let file = target;
  try {
    if (statSync(file).isDirectory()) file = join(file, 'index.html');
  } catch {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end(`not found: ${pathname}`);
    return;
  }

  try {
    const stat = statSync(file);
    response.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'content-length': stat.size,
      // The whole point of the examples is that a rebuild shows up on reload.
      'cache-control': 'no-store',
    });
    createReadStream(file).pipe(response);
  } catch {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end(`not found: ${pathname}`);
  }
});

server.listen(port, host, () => {
  console.log(`omniui serving ${root}`);
  console.log(`  http://127.0.0.1:${port}/examples/mall/index.html`);
  if (host === '0.0.0.0' || host === '::') {
    for (const list of Object.values(networkInterfaces())) {
      for (const entry of list ?? []) {
        if (entry.family === 'IPv4' && !entry.internal) {
          console.log(`  http://${entry.address}:${port}/examples/mall/index.html   (LAN)`);
        }
      }
    }
  }
});
