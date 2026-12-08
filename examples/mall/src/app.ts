import { createWebApp } from '@omniui/web';
import { pages, tokens } from './boot.js';

const container = document.getElementById('app');
if (!container) throw new Error('#app is missing from index.html');

const handle = createWebApp({
  container,
  initial: 'login',
  tokens,
  pages,
});

// Handy while poking at the demo from the console.
(globalThis as unknown as Record<string, unknown>)['omni'] = handle;
