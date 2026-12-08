import type {
  ButtonElement,
  ButtonRole,
  CardElement,
  DividerElement,
  Element,
  IconElement,
  ImageElement,
  LazyListElement,
  LazyRow,
  OverlayElement,
  RichTextElement,
  ScrollElement,
  SpacerElement,
  SpinnerElement,
  StackElement,
  TextElement,
  TextFieldElement,
  TextValue,
  ToggleElement,
} from './element.js';
import type { VisibleRange } from './page.js';

/**
 * Element builders.
 *
 * They are thin: the object you pass is the object that ships to the host.
 * No proxies, no getters, no hidden state — which is why a generated tree can
 * be serialised, diffed and logged without surprises.
 */

export const stack = (props: Omit<StackElement, 'kind'>): StackElement => ({
  kind: 'stack',
  ...props,
});

export const text = (props: Omit<TextElement, 'kind'>): TextElement => ({
  kind: 'text',
  ...props,
});

export const icon = (props: Omit<IconElement, 'kind'>): IconElement => ({
  kind: 'icon',
  ...props,
});

export const spacer = (props: Omit<SpacerElement, 'kind'> = { key: 'spacer' }): SpacerElement => ({
  kind: 'spacer',
  ...props,
});

export const spinner = (props: Omit<SpinnerElement, 'kind'>): SpinnerElement => ({
  kind: 'spinner',
  ...props,
});

export const card = (props: Omit<CardElement, 'kind'>): CardElement => ({ kind: 'card', ...props });

export const overlay = (props: Omit<OverlayElement, 'kind'>): OverlayElement => ({
  kind: 'overlay',
  ...props,
});

export const scroll = (props: Omit<ScrollElement, 'kind'>): ScrollElement => ({
  kind: 'scroll',
  ...props,
});

export const divider = (props: Omit<DividerElement, 'kind'>): DividerElement => ({
  kind: 'divider',
  ...props,
});

export const image = (props: Omit<ImageElement, 'kind'>): ImageElement => ({
  kind: 'image',
  ...props,
});

export const textField = (props: Omit<TextFieldElement, 'kind'>): TextFieldElement => ({
  kind: 'textField',
  ...props,
});

export const toggle = (props: Omit<ToggleElement, 'kind'>): ToggleElement => ({
  kind: 'toggle',
  ...props,
});

export const richText = (props: Omit<RichTextElement, 'kind'>): RichTextElement => ({
  kind: 'richText',
  ...props,
});

export interface ButtonOptions extends Omit<ButtonElement, 'kind' | 'children'> {
  /** Omit for an icon-only button. */
  label?: TextValue;
  /** Optional trailing icon. */
  icon?: string;
  /** Icon colour token; defaults to the role's foreground. */
  iconColor?: string;
  textStyle?: string;
}

/**
 * Button with the common icon+label layout already assembled, so pages do not
 * hand-build the same three nodes every time.
 */
export function button(options: ButtonOptions): ButtonElement {
  const { label, icon: iconName, iconColor, textStyle, ...rest } = options;
  const role: ButtonRole = rest.role ?? 'standard';
  const children: Element[] = [];
  const foreground = rest.color ?? defaultButtonTextColor(role);

  if (iconName) {
    children.push(
      icon({
        key: 'icon',
        icon: iconName,
        size: 'size-icon-row',
        color: iconColor ?? foreground,
      }),
    );
  }
  if (label !== undefined) {
    children.push(
      text({
        key: 'label',
        text: label,
        textStyle: textStyle ?? 'headline',
        color: foreground,
        maxLines: 1,
      }),
    );
  }

  return { kind: 'button', ...rest, role, children };
}

function defaultButtonTextColor(role: ButtonRole): string {
  switch (role) {
    case 'primary':
      return 'text-on-fill';
    case 'destructive':
      return 'text-on-fill';
    case 'cancel':
    case 'plain':
    case 'text':
      return 'accent';
    default:
      return 'text-primary';
  }
}

export interface LazyListOptions extends Omit<LazyListElement, 'kind' | 'rows' | 'rowCount'> {
  count: number;
  row: (index: number) => Element;
  /** Visible range from `ctx.range(key)`; when omitted only row 0..0 is built. */
  range?: VisibleRange;
  /** Rows built beyond each edge of the visible range. */
  overscan?: number;
}

/**
 * Build the rows for a lazy list around the reported range.
 *
 * The page keeps no bookkeeping: it asks for the range, hands over a row
 * factory, and the helper decides which indices exist this frame.
 */
export function lazyList(options: LazyListOptions): LazyListElement {
  const { count, row, range, overscan = 2, ...rest } = options;
  const first = Math.max(0, (range?.first ?? 0) - overscan);
  const last = Math.min(count - 1, (range?.last ?? 0) + overscan);
  const rows: LazyRow[] = [];
  for (let index = first; index <= last; index += 1) {
    rows.push({ index, element: row(index) });
  }
  return { kind: 'lazyList', ...rest, rowCount: count, rows };
}

/** Convenience: a vertical stack with a page background and safe-area padding. */
export function page(children: Element[], options: Partial<StackElement> = {}): StackElement {
  return stack({
    key: 'page',
    axis: 'vertical',
    crossAlignment: 'stretch',
    background: 'bg-page',
    spacing: 'space-16',
    ...options,
    children,
  });
}
