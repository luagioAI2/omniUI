/**
 * Design tokens.
 *
 * Tokens are the only way to express a colour, a size or a font. They are
 * resolved by the platform renderer, not by the logic layer — that is why the
 * same tree can render at 3x on a phone and 2x on a tablet without the logic
 * layer knowing anything about density.
 *
 * Naming convention:
 *   space-N     N logical units of spacing (4/8/12/16/24 …)
 *   radius-*    corner radius
 *   size-*      fixed box sizes (controls, icons, avatars)
 *   bg-*        page / surface / elevated backgrounds
 *   text-*      foreground colours
 *   fill-*      filled control backgrounds
 *   stroke-*    icon stroke weights and hairline widths
 *   opacity-*   disabled / busy / secondary
 *   <style>     font tokens, referenced by `textStyle` (body, headline, …)
 */

export interface FontToken {
  size: number;
  weight: number;
  lineHeight: number;
  /** Use the platform monospace family. */
  mono?: boolean;
  /** Letter spacing in logical units. */
  tracking?: number;
}

export interface ColorToken {
  light: string;
  dark: string;
}

export interface Tokens {
  color: Record<string, ColorToken>;
  space: Record<string, number>;
  radius: Record<string, number>;
  size: Record<string, number>;
  font: Record<string, FontToken>;
  stroke: Record<string, number>;
  opacity: Record<string, number>;
  shadow: Record<string, string>;
}

const color = (light: string, dark: string): ColorToken => ({ light, dark });

export const baseTokens: Tokens = {
  color: {
    'bg-page': color('#F2F2F7', '#0B0B0F'),
    'bg-surface': color('#FFFFFF', '#1C1C1E'),
    'bg-elevated': color('#FFFFFF', '#2C2C2E'),
    'bg-content': color('#FFFFFF', '#141416'),
    'bg-code': color('#F6F7F9', '#16171A'),
    'bg-scrim': color('rgba(0,0,0,0.40)', 'rgba(0,0,0,0.62)'),
    'bg-sidebar': color('#F7F7FA', '#171719'),

    'text-primary': color('#0B0B0F', '#F5F5F7'),
    'text-secondary': color('#6B6B72', '#A1A1AA'),
    'text-tertiary': color('#9A9AA1', '#6E6E76'),
    'text-on-fill': color('#FFFFFF', '#FFFFFF'),

    accent: color('#2F6BFF', '#5B8CFF'),
    'accent-soft': color('rgba(47,107,255,0.12)', 'rgba(91,140,255,0.18)'),
    destructive: color('#F04438', '#F97066'),

    'fill-secondary': color('#F1F2F5', '#242427'),
    'fill-tertiary': color('#E8E9ED', '#2E2E33'),
    'fill-field': color('#F1F2F5', '#242427'),
    'fill-pressed': color('rgba(0,0,0,0.06)', 'rgba(255,255,255,0.09)'),
    'fill-selected': color('rgba(47,107,255,0.10)', 'rgba(91,140,255,0.16)'),
    'fill-track-off': color('#D9DAE0', '#3A3A40'),
    'fill-knob': color('#FFFFFF', '#FFFFFF'),

    separator: color('rgba(60,60,67,0.14)', 'rgba(255,255,255,0.13)'),
    'separator-strong': color('rgba(60,60,67,0.26)', 'rgba(255,255,255,0.22)'),

    'icon-default': color('#6B6B72', '#A1A1AA'),
    'icon-disabled': color('#C4C4C9', '#5A5A62'),

    'status-online': color('#12B76A', '#32D583'),
    'status-attention': color('#F79009', '#FDB022'),
    'status-failed': color('#F04438', '#F97066'),
    'status-info': color('#2F6BFF', '#5B8CFF'),
  },

  space: {
    'space-1': 1,
    'space-2': 2,
    'space-3': 3,
    'space-4': 4,
    'space-5': 5,
    'space-6': 6,
    'space-7': 7,
    'space-8': 8,
    'space-10': 10,
    'space-12': 12,
    'space-14': 14,
    'space-16': 16,
    'space-18': 18,
    'space-20': 20,
    'space-22': 22,
    'space-24': 24,
    'space-28': 28,
    'space-32': 32,
    'space-36': 36,
    'space-40': 40,
    'space-48': 48,
    'space-60': 60,
  },

  radius: {
    'radius-badge': 6,
    'radius-segment': 8,
    'radius-group': 10,
    'radius-field': 10,
    'radius-tile': 12,
    'radius-card': 14,
    'radius-panel': 18,
    'radius-sheet': 22,
    'radius-pill': 999,
  },

  size: {
    'size-hairline': 1,
    'size-dot': 8,
    'size-icon-sm': 16,
    'size-icon-md': 20,
    'size-icon-row': 22,
    'size-icon-bar': 24,
    'size-icon-lg': 28,
    'size-avatar': 40,
    'size-avatar-stack': 28,
    'size-control-sm': 36,
    'size-control': 44,
    'size-control-lg': 52,
    'size-spinner-inline': 16,
    'size-spinner-button': 20,
    'size-spinner-page': 32,
    'size-row': 52,
    'size-tile': 64,
    'size-tile-lg': 88,
  },

  font: {
    title: { size: 28, weight: 700, lineHeight: 34, tracking: -0.4 },
    heading: { size: 20, weight: 600, lineHeight: 26, tracking: -0.2 },
    headline: { size: 17, weight: 600, lineHeight: 22 },
    'body-large': { size: 16, weight: 400, lineHeight: 22 },
    body: { size: 15, weight: 400, lineHeight: 20 },
    subhead: { size: 14, weight: 500, lineHeight: 18 },
    'row-title': { size: 15, weight: 500, lineHeight: 20 },
    label: { size: 13, weight: 500, lineHeight: 18 },
    footnote: { size: 13, weight: 400, lineHeight: 18 },
    caption: { size: 12, weight: 400, lineHeight: 16 },
    'mono-code': { size: 13, weight: 400, lineHeight: 18, mono: true },
    'mono-label': { size: 12, weight: 500, lineHeight: 16, mono: true },
    'mono-caption': { size: 11, weight: 400, lineHeight: 14, mono: true },
  },

  stroke: {
    'stroke-hairline': 0.5,
    'stroke-icon-thin': 1.25,
    'stroke-icon-light': 1.5,
    'stroke-icon': 1.75,
    'stroke-icon-mid': 2,
    'stroke-icon-bold': 2.25,
    'stroke-icon-heavy': 2.5,
  },

  opacity: {
    'opacity-disabled': 0.4,
    'opacity-busy': 0.6,
    'opacity-count': 0.72,
  },

  shadow: {
    'shadow-card': '0 1px 2px rgba(0,0,0,0.06), 0 8px 24px rgba(0,0,0,0.06)',
    'shadow-float': '0 4px 12px rgba(0,0,0,0.12), 0 16px 40px rgba(0,0,0,0.12)',
    'shadow-none': 'none',
  },
};

export type TokenCategory = keyof Tokens;

export interface ResolvedTokens {
  tokens: Tokens;
  /** Human-readable warnings for unknown token names, in resolution order. */
  warnings: string[];
}

function mergeSection<T extends Record<string, unknown>>(base: T, extra?: Partial<T>): T {
  if (!extra) return { ...base };
  return { ...base, ...extra } as T;
}

/**
 * Extend the base tokens. App-level tokens belong here, never in the framework
 * package — otherwise the framework is owned by its first demo app.
 */
export function defineTokens(overrides: Partial<Tokens> = {}): Tokens {
  return {
    color: mergeSection(baseTokens.color, overrides.color),
    space: mergeSection(baseTokens.space, overrides.space),
    radius: mergeSection(baseTokens.radius, overrides.radius),
    size: mergeSection(baseTokens.size, overrides.size),
    font: mergeSection(baseTokens.font, overrides.font),
    stroke: mergeSection(baseTokens.stroke, overrides.stroke),
    opacity: mergeSection(baseTokens.opacity, overrides.opacity),
    shadow: mergeSection(baseTokens.shadow, overrides.shadow),
  };
}

/** Categories whose values are plain numbers in logical units. */
const LENGTH_CATEGORIES: TokenCategory[] = ['space', 'size', 'radius', 'stroke'];

export class TokenResolver {
  readonly tokens: Tokens;
  readonly warnings: string[] = [];
  private warned = new Set<string>();

  constructor(tokens: Tokens = baseTokens) {
    this.tokens = tokens;
  }

  private warn(message: string): void {
    if (this.warned.has(message)) return;
    this.warned.add(message);
    this.warnings.push(message);
  }

  color(name: string | undefined, scheme: 'light' | 'dark'): string | undefined {
    if (!name) return undefined;
    const entry = this.tokens.color[name];
    if (!entry) {
      this.warn(`unknown colour token "${name}"`);
      return undefined;
    }
    return entry[scheme];
  }

  /** Resolve a length token. Numbers pass through as raw logical units. */
  length(name: string | number | undefined, fallback?: number): number | undefined {
    if (name === undefined) return fallback;
    if (typeof name === 'number') return name;
    for (const category of LENGTH_CATEGORIES) {
      const table = this.tokens[category] as Record<string, number>;
      const value = table[name];
      if (typeof value === 'number') return value;
    }
    this.warn(`unknown length token "${name}"`);
    return fallback;
  }

  font(name: string | undefined): FontToken {
    const entry = name ? this.tokens.font[name] : undefined;
    if (!entry) {
      if (name) this.warn(`unknown text style "${name}"`);
      return this.tokens.font.body ?? { size: 15, weight: 400, lineHeight: 20 };
    }
    return entry;
  }

  opacity(name: string | undefined): number | undefined {
    if (!name) return undefined;
    const value = this.tokens.opacity[name];
    if (typeof value !== 'number') {
      this.warn(`unknown opacity token "${name}"`);
      return undefined;
    }
    return value;
  }

  shadow(name: string | undefined): string | undefined {
    if (!name) return undefined;
    const value = this.tokens.shadow[name];
    if (!value) {
      this.warn(`unknown shadow token "${name}"`);
      return undefined;
    }
    return value;
  }

  /** Dump the token table as JSON, for native renderers. */
  toJSON(): Tokens {
    return this.tokens;
  }
}
