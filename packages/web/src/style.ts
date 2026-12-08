import type {
  ButtonElement,
  EdgeInsets,
  Element,
  ElementBase,
  StackElement,
  TextElement,
} from '../../core/src/element.js';
import type { FontToken, TokenResolver } from '../../core/src/tokens.js';

export type CSS = Record<string, string>;

const px = (value: number): string => `${value}px`;

/** Resolve logical insets, folding in safe-area insets when requested. */
export function insets(
  padding: EdgeInsets | undefined,
  resolver: TokenResolver,
  screenEdges: ElementBase['screenEdges'],
): string | undefined {
  const top = resolver.length(padding?.top, 0) ?? 0;
  const right = resolver.length(padding?.trailing, 0) ?? 0;
  const bottom = resolver.length(padding?.bottom, 0) ?? 0;
  const left = resolver.length(padding?.leading, 0) ?? 0;
  const safeTop = screenEdges === 'top' || screenEdges === 'topBottom';
  const safeBottom = screenEdges === 'bottom' || screenEdges === 'topBottom';

  if (!safeTop && !safeBottom) {
    if (!top && !right && !bottom && !left) return undefined;
    return `${px(top)} ${px(right)} ${px(bottom)} ${px(left)}`;
  }
  const topValue = safeTop ? `calc(${px(top)} + env(safe-area-inset-top, 0px))` : px(top);
  const bottomValue = safeBottom ? `calc(${px(bottom)} + env(safe-area-inset-bottom, 0px))` : px(bottom);
  return `${topValue} ${px(right)} ${bottomValue} ${px(left)}`;
}

const JUSTIFY: Record<string, string> = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  between: 'space-between',
};

const ALIGN: Record<string, string> = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  stretch: 'stretch',
};

/** Box-level declarations shared by every element. */
export function boxStyle(node: Element, resolver: TokenResolver, scheme: 'light' | 'dark'): CSS {
  const css: CSS = {
    'box-sizing': 'border-box',
    'min-width': '0',
  };

  const background = resolver.color(node.background, scheme);
  if (background) css['background'] = background;

  const radius = resolver.length(node.radius);
  if (radius !== undefined) css['border-radius'] = px(radius);

  const padding = insets(node.padding, resolver, node.screenEdges);
  if (padding) css['padding'] = padding;

  const width = resolver.length(node.width);
  if (width !== undefined) css['width'] = px(width);
  const height = resolver.length(node.height);
  if (height !== undefined) css['height'] = px(height);
  const minHeight = resolver.length(node.minHeight);
  if (minHeight !== undefined) css['min-height'] = px(minHeight);

  const shadow = resolver.shadow(node.shadow);
  if (shadow) css['box-shadow'] = shadow;

  const opacity = resolver.opacity(node.opacity);
  if (opacity !== undefined) css['opacity'] = String(opacity);
  if (node.enabled === false) {
    const disabled = resolver.opacity('opacity-disabled') ?? 0.4;
    css['opacity'] = String(disabled);
    css['pointer-events'] = 'none';
  }
  if (node.hidden) css['display'] = 'none';

  if (node.grow) {
    css['flex-grow'] = '1';
    css['flex-basis'] = '0%';
    // A growing child of a column must be allowed to shrink below its content
    // height, otherwise a scroll area can never become scrollable.
    css['min-height'] = css['min-height'] ?? '0';
  } else {
    css['flex-grow'] = '0';
    css['flex-shrink'] = node.shrink === false ? '0' : '1';
  }

  return css;
}

/** The four layout fields that define a flex container. */
export interface FlexInput {
  axis: 'horizontal' | 'vertical';
  spacing?: string;
  mainAlignment?: 'start' | 'center' | 'end' | 'between';
  crossAlignment?: 'start' | 'center' | 'end' | 'stretch';
}

/** `stack` / `scroll` flex container declarations. */
export function flexStyle(node: FlexInput, resolver: TokenResolver): CSS {
  const css: CSS = {
    display: 'flex',
    'flex-direction': node.axis === 'horizontal' ? 'row' : 'column',
  };
  const spacing = resolver.length(node.spacing);
  if (spacing) css['gap'] = px(spacing);
  const justify = node.mainAlignment ? JUSTIFY[node.mainAlignment] : undefined;
  if (justify) css['justify-content'] = justify;
  css['align-items'] = node.crossAlignment ? (ALIGN[node.crossAlignment] ?? 'stretch') : 'stretch';
  return css;
}

/** Text declarations. Line clamping needs a different strategy per case. */
export function textStyle(node: TextElement, resolver: TokenResolver, scheme: 'light' | 'dark'): CSS {
  const font = resolver.font(node.textStyle);
  const css: CSS = {
    display: 'block',
    'font-size': px(font.size),
    'font-weight': String(font.weight),
    'line-height': px(font.lineHeight),
    'letter-spacing': font.tracking ? px(font.tracking) : 'normal',
    'white-space': 'pre-wrap',
    'overflow-wrap': 'break-word',
    'font-family': font.mono ? 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' : 'inherit',
  };
  const color = resolver.color(node.color ?? 'text-primary', scheme);
  if (color) css['color'] = color;
  const alignment = node.textAlignment;
  if (alignment) css['text-align'] = alignment === 'start' ? 'left' : alignment === 'end' ? 'right' : 'center';

  if (node.maxLines === 1) {
    css['white-space'] = 'nowrap';
    css['text-overflow'] = 'ellipsis';
    css['overflow'] = 'hidden';
  } else if (node.maxLines && node.maxLines > 1) {
    css['display'] = '-webkit-box';
    css['-webkit-box-orient'] = 'vertical';
    css['-webkit-line-clamp'] = String(node.maxLines);
    css['overflow'] = 'hidden';
  }
  return css;
}

export function fontOf(resolver: TokenResolver, name: string | undefined): FontToken {
  return resolver.font(name);
}

/** Role-driven button appearance, mapped to the platform's own look. */
export function buttonStyle(node: ButtonElement, resolver: TokenResolver, scheme: 'light' | 'dark'): CSS {
  const role = node.role ?? 'standard';
  const css: CSS = {
    display: 'flex',
    'flex-direction': 'row',
    'align-items': 'center',
    'justify-content': 'center',
    'gap': px(resolver.length('space-8') ?? 8),
    'min-height': px(resolver.length(node.hitSize ?? 'size-control') ?? 44),
    'padding-left': px(resolver.length('space-16') ?? 16),
    'padding-right': px(resolver.length('space-16') ?? 16),
    'border-radius': px(resolver.length(node.radius ?? 'radius-pill') ?? 999),
    cursor: 'pointer',
    'user-select': 'none',
    'touch-action': 'manipulation',
  };

  const fill = (token: string): string | undefined => resolver.color(token, scheme);
  switch (role) {
    case 'primary':
      css['background'] = node.background ? (resolver.color(node.background, scheme) ?? fill('accent')!) : fill('accent')!;
      break;
    case 'destructive':
      css['background'] = fill('destructive')!;
      break;
    case 'plain':
    case 'text':
    case 'cancel':
    case 'reset':
      css['background'] = 'transparent';
      break;
    case 'secondary':
    case 'standard':
    default:
      css['background'] = node.background ? (resolver.color(node.background, scheme) ?? fill('fill-secondary')!) : fill('fill-secondary')!;
      break;
  }

  if (role === 'plain' || role === 'text') {
    css['padding-left'] = px(0);
    css['padding-right'] = px(0);
    css['min-height'] = px(resolver.length('space-20') ?? 20);
  }
  return css;
}
