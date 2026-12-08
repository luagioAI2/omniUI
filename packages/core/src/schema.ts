import type { ElementKind } from './element.js';

/**
 * Machine-readable element contract.
 *
 * This table is the source of truth for anything outside the TypeScript
 * package: the codegen emits it as `schema.json`, the validator walks it, and
 * a native renderer (Kotlin / Swift / ArkTS) can be written against it without
 * reading the TS implementation.
 */

export type PropType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'token'
  | 'length'
  | 'text'
  | 'element'
  | 'elements'
  | 'rows'
  | 'insets'
  | 'spans'
  | 'any';

export interface PropSpec {
  type: PropType;
  required?: boolean;
  values?: string[];
  note?: string;
}

export interface KindSpec {
  /** Whether the renderer walks `children`. */
  container: boolean;
  /** One-line description used by docs and by the validator's messages. */
  summary: string;
  props: Record<string, PropSpec>;
}

/**
 * Props every kind accepts. `note` is not decoration: it is the only
 * explanation a renderer author (or the generated docs) ever sees, so each one
 * says what the prop *does to layout*, not what it is called.
 */
const base = {
  key: { type: 'string', required: true, note: 'stable identity among siblings' },
  action: { type: 'string', note: 'tap dispatches {kind:"action", id}' },
  enabled: { type: 'boolean', note: 'false dims the node and stops `action` from firing' },
  hidden: { type: 'boolean', note: 'stays mounted but is not painted, so its state survives' },
  opacity: { type: 'token', note: 'opacity token, multiplied with the disabled dimming' },
  background: { type: 'token', note: 'fill token; omit for transparent' },
  pressedBackground: { type: 'token', note: 'fill token while pressed; omit to use the platform default' },
  radius: { type: 'token', note: 'corner radius token' },
  padding: { type: 'insets', note: 'insets; `leading`/`trailing` mirror automatically under RTL' },
  width: { type: 'length', note: 'fixed extent along the parent main axis; prefer `grow`' },
  height: { type: 'length', note: 'fixed extent across the parent main axis; prefer `minHeight`' },
  minHeight: { type: 'length', note: 'floor for content-sized nodes, e.g. a 44pt hit target' },
  grow: { type: 'boolean', note: 'takes the free space along the parent main axis' },
  shrink: { type: 'boolean', note: 'may shrink below its content when space runs out' },
  screenEdges: { type: 'string', values: ['top', 'bottom', 'topBottom'], note: 'extend padding into the safe area on these edges' },
  accessibilityLabel: { type: 'text', note: 'screen-reader text; defaults to the child text' },
  hitSize: { type: 'token', note: 'minimum touch target; the platform may raise it to its own minimum' },
  shadow: { type: 'token', note: 'shadow token; `shadow-none` for none' },
} satisfies Record<string, PropSpec>;

const axis = { type: 'string', values: ['horizontal', 'vertical'], note: 'main axis of the container' } satisfies PropSpec;
const crossAlignment = {
  type: 'string',
  values: ['start', 'center', 'end', 'stretch'],
  note: 'alignment perpendicular to `axis`',
} satisfies PropSpec;

export const ELEMENT_SCHEMA: Record<ElementKind, KindSpec> = {
  stack: {
    container: true,
    summary: 'Flex container along one axis. The primary layout primitive.',
    props: {
      ...base,
      axis: { ...axis, required: true },
      spacing: { type: 'token', note: 'gap between children along the main axis' },
      mainAlignment: {
        type: 'string',
        values: ['start', 'center', 'end', 'between'],
        note: 'distribution along the main axis; `between` is space-between',
      },
      crossAlignment,
      children: { type: 'elements', required: true, note: 'child elements; `key` must be unique among siblings' },
    },
  },
  text: {
    container: false,
    summary: 'Single run of text, wrapping or truncated by maxLines.',
    props: {
      ...base,
      text: { type: 'text', required: true, note: 'a literal, or {key,args} for the host to translate' },
      textStyle: { type: 'token', note: 'font token; defaults to `body`' },
      color: { type: 'token', note: 'foreground token; defaults to `text-primary`' },
      maxLines: { type: 'number', note: '1 truncates with an ellipsis, N clamps; omit to wrap freely' },
      textAlignment: { type: 'string', values: ['start', 'center', 'end'], note: 'horizontal alignment inside the text box' },
    },
  },
  icon: {
    container: false,
    summary: 'Vector icon from the renderer icon set.',
    props: {
      ...base,
      icon: { type: 'string', required: true, note: 'name from the renderer icon set' },
      size: { type: 'token', note: 'box size token; defaults to `size-icon-bar`' },
      color: { type: 'token', note: 'stroke colour token' },
      stroke: { type: 'token', note: 'stroke weight token' },
    },
  },
  button: {
    container: true,
    summary: 'Pressable container. Role decides the platform appearance.',
    props: {
      ...base,
      label: { type: 'text', note: 'shorthand: builds the label text for you' },
      role: {
        type: 'string',
        values: ['primary', 'secondary', 'standard', 'plain', 'text', 'destructive', 'cancel', 'reset'],
        note: 'platform appearance; `primary` is the filled accent style',
      },
      icon: { type: 'string', note: 'leading icon name' },
      textStyle: { type: 'token', note: 'font token for the label' },
      color: { type: 'token', note: 'label and icon colour token' },
      children: { type: 'elements', note: 'explicit content, used instead of `label`/`icon`' },
    },
  },
  spacer: {
    container: false,
    summary: 'Absorbs or reserves space along the parent main axis.',
    props: { ...base, size: { type: 'token', note: 'fixed size; omit to absorb all free space' } },
  },
  spinner: {
    container: false,
    summary: 'Indeterminate progress indicator.',
    props: {
      ...base,
      size: { type: 'token', note: 'diameter token' },
      color: { type: 'token', note: 'indicator colour token' },
    },
  },
  scroll: {
    container: true,
    summary: 'Scrollable viewport with a single content stack.',
    props: {
      ...base,
      axis: { ...axis, required: true },
      spacing: { type: 'token', note: 'gap between children along the main axis' },
      crossAlignment,
      edgeFade: { type: 'boolean', note: 'fade content out at the scroll edges' },
      children: { type: 'elements', required: true, note: 'child elements; `key` must be unique among siblings' },
    },
  },
  lazyList: {
    container: false,
    summary: 'Virtualised list. Host reports the visible range, page supplies nearby rows.',
    props: {
      ...base,
      rowCount: { type: 'number', required: true, note: 'total rows; the list must never need them all mounted' },
      rows: { type: 'rows', required: true, note: 'only the rows in the visible range plus overscan' },
      estimatedRowHeight: {
        type: 'token',
        note: 'seed height token; measured heights correct it after the first paint',
      },
      spacing: { type: 'token', note: 'gap between rows' },
      rangeAction: { type: 'string', note: 'action id dispatched when the visible range changes' },
      reveal: { type: 'number', note: 'row index to scroll into view' },
    },
  },
  card: {
    container: true,
    summary: 'Grouping surface with a background and radius.',
    props: {
      ...base,
      axis,
      spacing: { type: 'token', note: 'gap between children along the main axis' },
      mainAlignment: {
        type: 'string',
        values: ['start', 'center', 'end', 'between'],
        note: 'distribution along the main axis',
      },
      crossAlignment,
      children: { type: 'elements', required: true, note: 'child elements; `key` must be unique among siblings' },
    },
  },
  overlay: {
    container: true,
    summary: 'Stacks children on top of each other, anchored by overlayAlignment.',
    props: {
      ...base,
      overlayAlignment: { ...crossAlignment, note: 'anchor for children on both axes' },
      children: { type: 'elements', required: true, note: 'painted in order, last on top' },
    },
  },
  divider: {
    container: false,
    summary: 'Hairline separator.',
    props: {
      ...base,
      axis,
      color: { type: 'token', note: 'line colour token; defaults to `separator`' },
      thickness: { type: 'token', note: 'line width token; defaults to `stroke-hairline`' },
    },
  },
  image: {
    container: false,
    summary: 'Raster image.',
    props: {
      ...base,
      src: { type: 'string', required: true, note: 'URL or app-relative path' },
      fit: { type: 'string', values: ['cover', 'contain', 'fill'], note: 'how the image fills its box' },
    },
  },
  textField: {
    container: false,
    summary: 'Single-line text input.',
    props: {
      ...base,
      value: { type: 'string', required: true, note: 'current text; the page owns it and updates it on change' },
      placeholder: { type: 'text', note: 'hint shown while empty' },
      secure: { type: 'boolean', note: 'mask the characters' },
      keyboard: { type: 'string', values: ['default', 'email', 'number', 'phone', 'url'], note: 'soft keyboard type' },
      autocapitalize: {
        type: 'string',
        values: ['none', 'sentences', 'words', 'characters'],
        note: 'automatic capitalisation mode',
      },
      autocorrect: { type: 'boolean', note: 'allow the platform spell checker' },
      textStyle: { type: 'token', note: 'font token for the entered text' },
      color: { type: 'token', note: 'text colour token' },
      placeholderColor: { type: 'token', note: 'placeholder colour token' },
      changeAction: { type: 'string', note: 'action id dispatched on every keystroke' },
      submitAction: { type: 'string', note: 'action id dispatched by the keyboard submit key' },
    },
  },
  toggle: {
    container: false,
    summary: 'Boolean switch.',
    props: {
      ...base,
      on: { type: 'boolean', required: true, note: 'current state; the page owns it' },
      changeAction: { type: 'string', note: 'action id dispatched when the user flips it' },
      trackColor: { type: 'token', note: 'track colour when on; defaults to `accent`' },
      knobColor: { type: 'token', note: 'knob colour; defaults to `fill-knob`' },
    },
  },
  richText: {
    container: false,
    summary: 'Multiple styled runs inside one paragraph.',
    props: {
      ...base,
      spans: { type: 'spans', required: true, note: 'the runs, in reading order' },
      maxLines: { type: 'number', note: '1 truncates with an ellipsis, N clamps; omit to wrap freely' },
      textAlignment: { type: 'string', values: ['start', 'center', 'end'], note: 'horizontal alignment inside the text box' },
    },
  },
  native: {
    container: false,
    summary: 'Escape hatch embedding a host-provided native view by name.',
    props: {
      ...base,
      view: { type: 'string', required: true, note: 'registered native view name' },
      props: { type: 'any', note: 'opaque payload handed to the host view' },
      source: { type: 'any', note: 'optional child element tree the host view may render' },
    },
  },
};

export const ELEMENT_KINDS = Object.keys(ELEMENT_SCHEMA) as ElementKind[];
