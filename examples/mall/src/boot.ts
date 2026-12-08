/**
 * Platform-neutral entry point.
 *
 * This is the half of the app that every platform shares: the pages, the theme
 * and the token table. It deliberately touches no DOM and no host API — the
 * platform supplies an `AppHost` and gets a `Commit` back. `app.ts` wires this
 * to the browser; the Android shell wires the same module to QuickJS.
 *
 * Keeping the split here (and not inside the pages) is what makes "one tree of
 * logic, many painters" true rather than aspirational.
 */
import { App, type AppHost, type PageMap } from '@omniui/core';
import { tokens } from './theme.js';
import { CreatePage } from './pages/create.js';
import { HallPage } from './pages/hall.js';
import { LoginPage } from './pages/login.js';

export const pages: PageMap = {
  login: () => new LoginPage(),
  hall: () => new HallPage(),
  create: () => new CreatePage(),
};

export interface BootOptions {
  host: AppHost;
  initial?: string;
  scheme?: 'light' | 'dark';
}

/** Build the runtime around a host, with this app's pages and theme. */
export function boot(options: BootOptions): App {
  const app = new App({
    pages,
    tokens,
    ...(options.scheme ? { scheme: options.scheme } : {}),
  });
  app.mount(options.host, options.initial ?? 'login');
  return app;
}

export { tokens };
