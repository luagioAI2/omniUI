import { createWebApp } from '@omniui/web';
import { tokens } from './theme.js';
import { CreatePage } from './pages/create.js';
import { HallPage } from './pages/hall.js';
import { LoginPage } from './pages/login.js';

const container = document.getElementById('app');
if (!container) throw new Error('#app is missing from index.html');

const handle = createWebApp({
  container,
  initial: 'login',
  tokens,
  pages: {
    login: () => new LoginPage(),
    hall: () => new HallPage(),
    create: () => new CreatePage(),
  },
});

// Handy while poking at the demo from the console.
(globalThis as unknown as Record<string, unknown>)['omni'] = handle;
