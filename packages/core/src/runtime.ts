import type { Frame, TextValue } from './element.js';
import { normalizeFrame } from './page.js';
import type { RenderResult } from './element.js';
import type {
  Effect,
  OmniEvent,
  Page,
  PageContext,
  PageFactory,
  PageMap,
  Translator,
  VisibleRange,
} from './page.js';
import type { Tokens } from './tokens.js';

export interface Commit {
  frame: Frame;
  effects: Effect[];
  /** Page currently on top. */
  page: string;
  /** Stack depth, so the host can drive transitions. */
  depth: number;
  /** True when the top page changed since the previous commit. */
  pageChanged: boolean;
}

export interface AppHost {
  commit(update: Commit): void;
}

export interface AppOptions {
  pages: PageMap;
  tokens?: Tokens;
  translate?: Translator;
  /** Initial colour scheme; the host may override with `setScheme`. */
  scheme?: 'light' | 'dark';
}

interface StackEntry {
  name: string;
  instance: Page;
  mode: 'push' | 'sheet';
}

const defaultTranslate: Translator = (key) => key;

/**
 * Platform-agnostic application runtime.
 *
 * It owns the page stack, the visible-range map for lazy lists, timers and the
 * effect queue. It knows nothing about the DOM, Android views or anything
 * else — a host only implements `commit`.
 */
export class App {
  private readonly pages: PageMap;
  private readonly translate: Translator;
  readonly tokens?: Tokens;

  private stack: StackEntry[] = [];
  private ranges = new Map<string, VisibleRange>();
  private pendingEffects: Effect[] = [];
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private host: AppHost | null = null;
  private size = { width: 0, height: 0 };
  private currentScheme: 'light' | 'dark';
  private lastPage = '';
  private rendering = false;

  constructor(options: AppOptions) {
    this.pages = options.pages;
    this.translate = options.translate ?? defaultTranslate;
    this.tokens = options.tokens;
    this.currentScheme = options.scheme ?? 'light';
  }

  get context(): PageContext {
    return this.pageContext;
  }

  private pageContext: PageContext = {
    range: (key) => this.ranges.get(key),
    viewport: () => ({ ...this.size }),
    t: (value: TextValue) => this.text(value),
    scheme: () => this.currentScheme,
    effect: (effect) => {
      this.pendingEffects.push(effect);
    },
    startTimer: (id, ms, repeat = false) => this.startTimer(id, ms, repeat),
    stopTimer: (id) => this.stopTimer(id),
    push: (page, params) => this.push(page, params),
    pop: () => {
      this.pop();
    },
    presentSheet: (page, params) => this.push(page, params, 'sheet'),
    dismissSheet: () => {
      this.pop();
    },
  };

  /** Bind a host and render the first frame. */
  mount(host: AppHost, initialPage: string, params?: unknown): void {
    this.host = host;
    const factory = this.requirePage(initialPage);
    const entry: StackEntry = { name: initialPage, instance: factory(params), mode: 'push' };
    this.stack.push(entry);
    entry.instance.onAppear?.();
    this.render();
  }

  /** Detach the host and stop timers. */
  unmount(): void {
    for (const handle of this.timers.values()) clearTimeout(handle);
    this.timers.clear();
    this.stack = [];
    this.ranges.clear();
    this.host = null;
  }

  get page(): string {
    return this.stack[this.stack.length - 1]?.name ?? '';
  }

  get depth(): number {
    return this.stack.length;
  }

  push(page: string, params?: unknown, mode: 'push' | 'sheet' = 'push'): void {
    const factory = this.requirePage(page);
    this.top()?.instance.onDisappear?.();
    const entry: StackEntry = { name: page, instance: factory(params), mode };
    this.stack.push(entry);
    entry.instance.onAppear?.();
    this.render();
  }

  /** Pop the top page. Returns false when the stack cannot go back further. */
  pop(): boolean {
    if (this.stack.length <= 1) return false;
    const entry = this.stack.pop();
    entry?.instance.onDisappear?.();
    this.top()?.instance.onAppear?.();
    this.render();
    return true;
  }

  /** Replace the whole stack with a single page. */
  reset(page: string, params?: unknown): void {
    for (const entry of this.stack) entry.instance.onDisappear?.();
    this.stack = [];
    this.ranges.clear();
    this.push(page, params);
  }

  setViewport(width: number, height: number): void {
    if (this.size.width === width && this.size.height === height) return;
    this.size = { width, height };
    this.render();
  }

  setScheme(scheme: 'light' | 'dark'): void {
    if (this.currentScheme === scheme) return;
    this.currentScheme = scheme;
    this.dispatch({ kind: 'traitsChanged', scheme, textScale: 1 });
  }

  /** Report the visible range of a lazy list, from the host. */
  setRange(id: string, range: VisibleRange): void {
    const previous = this.ranges.get(id);
    if (previous && previous.first === range.first && previous.last === range.last) return;
    this.ranges.set(id, range);
    this.dispatch({ kind: 'range', id, range, count: 0 });
  }

  dispatch(event: OmniEvent): void {
    const entry = this.top();
    if (!entry) return;

    // A visible-range report is host state, not page state: remember it so
    // `ctx.range(key)` answers correctly on the next render, then let the page
    // observe it too (it may want to prefetch).
    if (event.kind === 'range') {
      this.ranges.set(event.id, event.range);
    }

    if (event.kind === 'back') {
      const decision = entry.instance.onBack?.();
      if (decision === false) return;
      if (!this.pop()) {
        this.pendingEffects.push({ kind: 'log', level: 'info', message: 'back ignored: root page' });
        this.flush();
      }
      return;
    }

    entry.instance.dispatch?.(event, this.pageContext);
    this.render();
  }

  /** Re-render the current page and push the result to the host. */
  render(): void {
    if (this.rendering) return;
    const entry = this.top();
    if (!entry || !this.host) return;
    this.rendering = true;
    try {
      const result: RenderResult = entry.instance.render(this.pageContext);
      const frame = normalizeFrame(result);
      const effects = this.pendingEffects;
      this.pendingEffects = [];
      const pageChanged = this.lastPage !== entry.name;
      this.lastPage = entry.name;
      this.host.commit({
        frame,
        effects,
        page: entry.name,
        depth: this.stack.length,
        pageChanged,
      });
    } finally {
      this.rendering = false;
    }
  }

  private flush(): void {
    if (this.pendingEffects.length === 0) return;
    this.render();
  }

  private top(): StackEntry | undefined {
    return this.stack[this.stack.length - 1];
  }

  private requirePage(name: string): PageFactory {
    const factory = this.pages[name];
    if (!factory) {
      throw new Error(`unknown page "${name}". Registered: ${Object.keys(this.pages).join(', ')}`);
    }
    return factory;
  }

  private text(value: TextValue): string {
    if (typeof value === 'string') return value;
    return this.translate(value.key, value.args);
  }

  private startTimer(id: string, ms: number, repeat: boolean): void {
    this.stopTimer(id);
    const tick = (): void => {
      // A one-shot handle is dead the moment it fires; keeping it in the map
      // would leak one entry per generate-style timer.
      if (!repeat) this.timers.delete(id);
      this.dispatch({ kind: 'timer', id });
    };
    if (repeat) {
      const handle = setInterval(tick, ms);
      this.timers.set(id, handle as unknown as ReturnType<typeof setTimeout>);
    } else {
      this.timers.set(id, setTimeout(tick, ms));
    }
  }

  private stopTimer(id: string): void {
    const handle = this.timers.get(id);
    if (handle === undefined) return;
    clearTimeout(handle);
    clearInterval(handle as unknown as ReturnType<typeof setInterval>);
    this.timers.delete(id);
  }
}
