import type { Frame, RenderResult, TextValue } from './element.js';

/** Events flow from the host into the logic layer. */
export type OmniEvent =
  | { kind: 'action'; id: string }
  | { kind: 'change'; id: string; value: string }
  | { kind: 'submit'; id: string; value: string }
  | { kind: 'toggle'; id: string; on: boolean }
  | { kind: 'range'; id: string; range: VisibleRange; count: number }
  | { kind: 'scroll'; id: string; x: number; y: number }
  | { kind: 'appear' }
  | { kind: 'disappear' }
  | { kind: 'back' }
  | { kind: 'traitsChanged'; scheme: 'light' | 'dark'; textScale: number }
  | { kind: 'timer'; id: string }
  | { kind: 'service'; id: string; payload?: unknown };

export interface VisibleRange {
  first: number;
  last: number;
}

/** Side effects the logic layer asks the host to perform. */
export type Effect =
  | { kind: 'clipboardWrite'; text: string }
  | { kind: 'openLink'; link: string }
  | { kind: 'haptic'; style: 'light' | 'medium' | 'heavy' | 'success' | 'warning' }
  | { kind: 'toast'; text: TextValue; icon?: string; action?: { id: string; label: TextValue } }
  | { kind: 'log'; level: 'info' | 'warn' | 'error'; message: string };

/** Read-only view of the app, passed to `render`. */
export interface RenderContext {
  /** Visible range last reported by the host for a lazy list key. */
  range(key: string): VisibleRange | undefined;
  /** Logical viewport size. Most pages should not need it. */
  viewport(): { width: number; height: number };
  /** Resolve a literal or a localisation key. */
  t(value: TextValue): string;
  /** Current colour scheme. */
  scheme(): 'light' | 'dark';
}

/**
 * The page's handle on the app. Pages never import a global singleton — the
 * context is passed in, which keeps them testable and lets a single process
 * host more than one app.
 */
export interface PageContext extends RenderContext {
  effect(effect: Effect): void;
  startTimer(id: string, ms: number, repeat?: boolean): void;
  stopTimer(id: string): void;
  push(page: string, params?: unknown): void;
  pop(): void;
  presentSheet(page: string, params?: unknown): void;
  dismissSheet(): void;
}

/**
 * A page is a class with a `render` method and an optional `dispatch`.
 * There is no reactivity and no dependency tracking: state is plain fields,
 * `render` reads them, `dispatch` mutates them. That is the whole model, and
 * it is why generated code stays readable.
 */
export interface Page {
  render(ctx: PageContext): RenderResult;
  dispatch?(event: OmniEvent, ctx: PageContext): void;
  onAppear?(): void;
  onDisappear?(): void;
  /**
   * Called when the host requests a back navigation.
   * Return `false` to keep the page (e.g. show a confirm dialog instead).
   */
  onBack?(): boolean | void;
}

export type PageFactory = (params?: unknown) => Page;

export type PageMap = Record<string, PageFactory>;

export type Translator = (key: string, args?: string[]) => string;

export function normalizeFrame(result: RenderResult): Frame {
  if (result && typeof result === 'object' && 'root' in result) {
    return result as Frame;
  }
  return { root: result };
}
