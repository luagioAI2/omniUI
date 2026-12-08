/**
 * OmniUI element model.
 *
 * An element tree is the only thing the logic layer produces. It contains
 * **no pixels**: every dimension, colour and font is a named token that the
 * platform renderer resolves. Layout is expressed as intent (`axis`, `spacing`,
 * `padding`, `grow`, alignment) and resolved by the platform's own layout
 * engine — flexbox on the Web, LinearLayout on Android, UIStackView on iOS,
 * Flex on HarmonyOS.
 *
 * That is what makes four-platform rendering tractable: there is no layout
 * engine to port, only a mapping to engines that already exist.
 */

/** A semantic design token name, e.g. `space-16`, `bg-surface`, `radius-card`. */
export type Token = string;

/**
 * Text may be a literal string, or a localisation key resolved by the host.
 * Renderers receive a `translate` function; returning the key unchanged is a
 * valid fallback for apps that do not need i18n.
 */
export type TextValue = string | { key: string; args?: string[] };

export type Axis = 'horizontal' | 'vertical';

/** Main-axis distribution. `between` maps to `space-between`. */
export type MainAlignment = 'start' | 'center' | 'end' | 'between';

/** Cross-axis alignment. `stretch` is the default for most containers. */
export type CrossAlignment = 'start' | 'center' | 'end' | 'stretch';

export type ScreenEdge = 'top' | 'bottom' | 'topBottom';

export type TextAlignment = 'start' | 'center' | 'end';

/**
 * Semantic button role. Renderers map these to the platform's own control
 * appearance instead of a colour token — this is what makes a button look
 * native on each platform while staying identical in structure.
 */
export type ButtonRole =
  | 'primary'
  | 'secondary'
  | 'standard'
  | 'plain'
  | 'text'
  | 'destructive'
  | 'cancel'
  | 'reset';

export type ElementKind =
  | 'stack'
  | 'text'
  | 'icon'
  | 'button'
  | 'spacer'
  | 'spinner'
  | 'scroll'
  | 'lazyList'
  | 'card'
  | 'overlay'
  | 'divider'
  | 'image'
  | 'textField'
  | 'toggle'
  | 'richText'
  | 'native';

/** Logical insets. `leading`/`trailing` are RTL-aware, unlike left/right. */
export interface EdgeInsets {
  top?: Token;
  leading?: Token;
  bottom?: Token;
  trailing?: Token;
}

/**
 * Properties shared by every element.
 *
 * `width`/`height`/`minHeight` accept a token or a raw number. A number is an
 * escape hatch measured in the platform's logical unit (px on Web, dp on
 * Android, pt on iOS, vp on HarmonyOS) — prefer a token.
 */
export interface ElementBase {
  /** Stable identity within its parent. Drives diffing, reuse and scroll state. */
  key: string;
  kind: ElementKind;
  /** Interaction id. A tap dispatches `{ kind: 'action', id: action }`. */
  action?: string;
  enabled?: boolean;
  hidden?: boolean;
  opacity?: Token;
  background?: Token;
  pressedBackground?: Token;
  radius?: Token;
  padding?: EdgeInsets;
  width?: Token | number;
  height?: Token | number;
  minHeight?: Token | number;
  /** Take remaining main-axis space. */
  grow?: boolean;
  /** Give up space when the container overflows. */
  shrink?: boolean;
  /** Extend into the safe area on the given edges. */
  screenEdges?: ScreenEdge;
  accessibilityLabel?: TextValue;
  /** Minimum touch target. Use `size-control` for anything tappable. */
  hitSize?: Token;
  shadow?: Token;
}

export interface StackElement extends ElementBase {
  kind: 'stack';
  axis: Axis;
  /** Gap between children, e.g. `space-8`. */
  spacing?: Token;
  mainAlignment?: MainAlignment;
  crossAlignment?: CrossAlignment;
  children: Element[];
}

export interface TextElement extends ElementBase {
  kind: 'text';
  text: TextValue;
  /** Font token, e.g. `body`, `headline`, `mono-code`. */
  textStyle?: Token;
  color?: Token;
  /** Truncate after N lines. Omit for natural wrapping. */
  maxLines?: number;
  textAlignment?: TextAlignment;
}

export interface IconElement extends ElementBase {
  kind: 'icon';
  /** Icon id from the renderer's icon set. */
  icon: string;
  /** Square size token, e.g. `size-icon-row`. */
  size?: Token;
  color?: Token;
  /** Stroke weight token, e.g. `stroke-icon`, `stroke-icon-bold`. */
  stroke?: Token;
}

/**
 * A pressable container. Provide `label` for the common case, or `children`
 * when the content is richer (icon + text + badge).
 */
export interface ButtonElement extends ElementBase {
  kind: 'button';
  label?: TextValue;
  role?: ButtonRole;
  icon?: string;
  textStyle?: Token;
  color?: Token;
  children?: Element[];
}

export interface SpacerElement extends ElementBase {
  kind: 'spacer';
  /** Fixed size along the parent's main axis. Omit to let it absorb space. */
  size?: Token;
}

export interface SpinnerElement extends ElementBase {
  kind: 'spinner';
  size?: Token;
  color?: Token;
}

export interface ScrollElement extends ElementBase {
  kind: 'scroll';
  axis: Axis;
  spacing?: Token;
  crossAlignment?: CrossAlignment;
  padding?: EdgeInsets;
  /** Show a fade at the scroll edges. */
  edgeFade?: boolean;
  children: Element[];
}

/** One visible row of a lazy list, with the index it represents. */
export interface LazyRow {
  index: number;
  element: Element;
}

/**
 * Virtualised list. The host reports the visible range, the logic layer
 * supplies only the rows near it. `estimatedRowHeight` seeds the scroll
 * geometry before real heights are measured.
 */
export interface LazyListElement extends ElementBase {
  kind: 'lazyList';
  /** Total number of rows, including ones not currently built. */
  rowCount: number;
  rows: LazyRow[];
  estimatedRowHeight?: Token;
  spacing?: Token;
  /** Action dispatched when the visible range changes. */
  rangeAction?: string;
  /** Scroll to this row index on the next frame. */
  reveal?: number;
}

export interface CardElement extends ElementBase {
  kind: 'card';
  axis?: Axis;
  spacing?: Token;
  padding?: EdgeInsets;
  mainAlignment?: MainAlignment;
  crossAlignment?: CrossAlignment;
  children: Element[];
}

export interface OverlayElement extends ElementBase {
  kind: 'overlay';
  /** Where children are anchored inside the overlay box. */
  overlayAlignment?: CrossAlignment;
  children: Element[];
}

export interface DividerElement extends ElementBase {
  kind: 'divider';
  axis?: Axis;
  color?: Token;
  thickness?: Token;
}

export interface ImageElement extends ElementBase {
  kind: 'image';
  src: string;
  /** How the image fills its box. */
  fit?: 'cover' | 'contain' | 'fill';
}

export interface TextFieldElement extends ElementBase {
  kind: 'textField';
  /** Current value, supplied by the logic layer. */
  value: string;
  placeholder?: TextValue;
  secure?: boolean;
  keyboard?: 'default' | 'email' | 'number' | 'phone' | 'url';
  autocapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  autocorrect?: boolean;
  textStyle?: Token;
  color?: Token;
  placeholderColor?: Token;
  /** Dispatched on every keystroke: `{ kind: 'change', id, value }`. */
  changeAction?: string;
  /** Dispatched on submit: `{ kind: 'submit', id, value }`. */
  submitAction?: string;
}

export interface ToggleElement extends ElementBase {
  kind: 'toggle';
  on: boolean;
  /** Dispatched on flip: `{ kind: 'toggle', id, on }`. */
  changeAction?: string;
  trackColor?: Token;
  knobColor?: Token;
}

/** Multi-style text, e.g. a diff or a syntax-highlighted snippet. */
export interface RichTextElement extends ElementBase {
  kind: 'richText';
  spans: Array<{ text: string; textStyle?: Token; color?: Token }>;
  maxLines?: number;
  textAlignment?: TextAlignment;
}

/**
 * An escape hatch that embeds a platform-native view by name. Use it for
 * things a semantic tree cannot express well (a terminal, a code editor, a
 * map). The host decides what `view` means; unknown names are a no-op.
 */
export interface NativeElement extends ElementBase {
  kind: 'native';
  view: string;
  props?: Record<string, unknown>;
  /** Optional data subscription the native view pulls from. */
  source?: { kind: 'subscription'; service: Record<string, unknown> };
}

export type Element =
  | StackElement
  | TextElement
  | IconElement
  | ButtonElement
  | SpacerElement
  | SpinnerElement
  | ScrollElement
  | LazyListElement
  | CardElement
  | OverlayElement
  | DividerElement
  | ImageElement
  | TextFieldElement
  | ToggleElement
  | RichTextElement
  | NativeElement;

/** Container kinds whose children the renderer walks. */
export const CONTAINER_KINDS: ReadonlySet<ElementKind> = new Set<ElementKind>([
  'stack',
  'scroll',
  'card',
  'overlay',
  'button',
]);

/** Everything a page can return for one frame. */
export interface Frame {
  root: Element;
  /** Page title, forwarded to the host. */
  title?: string;
  /** Force a colour scheme for this page. */
  appearance?: 'light' | 'dark' | 'system';
  /** Whether the platform back gesture is allowed to pop this page. */
  backGesture?: boolean;
  /** Fill colour above the safe area (notch / status bar). */
  topFill?: Token;
  /** Fill colour below the safe area (home indicator). */
  bottomFill?: Token;
  /** Extend content under the keyboard instead of resizing. */
  keyboardAvoidance?: 'resize' | 'pan' | 'none';
}

/** A page returns either a bare root element or a full frame. */
export type RenderResult = Element | Frame;
