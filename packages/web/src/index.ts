import { App } from '../../core/src/runtime.js';
import type { AppHost } from '../../core/src/runtime.js';
import type { PageMap, Translator } from '../../core/src/page.js';
import { TokenResolver, type Tokens } from '../../core/src/tokens.js';
import { WebRenderer } from './renderer.js';

export * from '../../core/src/index.js';
export { WebRenderer } from './renderer.js';
export { VirtualList } from './lazy.js';
export { ICONS } from './icons.js';

export interface CreateWebAppOptions {
  container: HTMLElement;
  pages: PageMap;
  /** Page to mount first. */
  initial: string;
  tokens?: Tokens;
  translate?: Translator;
  /** Validate every frame and log token mistakes. Defaults to true. */
  dev?: boolean;
  /** Override the detected colour scheme. */
  scheme?: 'light' | 'dark';
}

export interface WebAppHandle {
  app: App;
  renderer: WebRenderer;
  destroy(): void;
}

/**
 * Mount an OmniUI app into a DOM container.
 *
 * This is the only Web-specific entry point an application needs. Everything
 * below it — element model, runtime, tokens — is platform agnostic.
 */
export function createWebApp(options: CreateWebAppOptions): WebAppHandle {
  const { container } = options;
  const dev = options.dev ?? true;

  prepareDocument(container, options.tokens);

  const renderer = new WebRenderer({
    container,
    ...(options.tokens ? { tokens: options.tokens } : {}),
    ...(options.translate ? { translate: options.translate } : {}),
    dev,
  });

  const app = new App({
    pages: options.pages,
    ...(options.tokens ? { tokens: options.tokens } : {}),
    ...(options.translate ? { translate: options.translate } : {}),
  });

  const media = window.matchMedia?.('(prefers-color-scheme: dark)');
  const initialScheme: 'light' | 'dark' =
    options.scheme ?? (media?.matches ? 'dark' : 'light');
  renderer.setScheme(initialScheme);
  app.setScheme(initialScheme);

  renderer.on({ onEvent: (event) => app.dispatch(event) });

  const measure = (): { width: number; height: number } => ({
    width: container.clientWidth || window.innerWidth,
    height: container.clientHeight || window.innerHeight,
  });
  const size = measure();
  app.setViewport(size.width, size.height);
  app.mount(renderer as AppHost, options.initial);

  const observer =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          const next = measure();
          app.setViewport(next.width, next.height);
        })
      : null;
  observer?.observe(container);

  const onSchemeChange = (event: MediaQueryListEvent): void => {
    if (options.scheme) return;
    const scheme = event.matches ? 'dark' : 'light';
    renderer.setScheme(scheme);
    app.setScheme(scheme);
    app.render();
  };
  media?.addEventListener('change', onSchemeChange);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && app.depth > 1) {
      app.dispatch({ kind: 'back' });
    }
  };
  window.addEventListener('keydown', onKeyDown);

  if (dev) {
    queueMicrotask(() => {
      for (const warning of renderer.tokenWarnings) console.warn(`[omniui] ${warning}`);
    });
  }

  return {
    app,
    renderer,
    destroy() {
      observer?.disconnect();
      media?.removeEventListener('change', onSchemeChange);
      window.removeEventListener('keydown', onKeyDown);
      app.unmount();
      renderer.dispose();
    },
  };
}

/** Make the host page behave like an app shell instead of a document. */
function prepareDocument(container: HTMLElement, tokens?: Tokens): void {
  const resolver = new TokenResolver(tokens);
  const scheme = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  const page = resolver.color('bg-page', scheme) ?? '#fff';

  const html = document.documentElement;
  html.style.height = '100%';
  html.style.overflow = 'hidden';
  html.style.background = page;
  document.body.style.margin = '0';
  document.body.style.height = '100%';
  document.body.style.overflow = 'hidden';
  document.body.style.background = page;
  container.style.position = 'relative';
  container.style.width = '100%';
  container.style.height = '100%';
  container.style.overflow = 'hidden';
  container.style.background = page;
}
