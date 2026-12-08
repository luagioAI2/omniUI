/**
 * Semantic components.
 *
 * The problem this solves: a small visual change ("this label should be
 * lighter", "the primary button is too tall") currently means editing every page
 * that repeats the pattern. With several platforms and an AI doing the editing,
 * the copies drift and the ends stop matching.
 *
 * A component here is not a new concept — it is a plain function from props to an
 * element, with every token baked in. Two consequences that matter:
 *
 *  - There is exactly one place to change.
 *  - `pageHeader` cannot be given a raw pixel, because it has no prop for one.
 *
 * Deliberately *not* included: state, lifecycle, slots with complex contracts, or
 * anything a function call cannot express. If a piece of UI needs those, write it
 * as a page method; components are for the repeated, boring parts.
 */
import { icon, spacer, stack, text } from './build.js';
import type { Element, TextValue, Token } from './element.js';

/**
 * A labelled field group: small caps label above the control.
 *
 * Used by every form in every app, which is exactly why it belongs here: the
 * label's style, colour and gap should not be retyped per page.
 */
export function field(options: {
  key: string;
  label: TextValue;
  /** The control — usually a `textField`. */
  control: Element;
  hint?: TextValue;
}): Element {
  const children: Element[] = [
    text({
      key: `${options.key}-label`,
      text: options.label,
      textStyle: 'label',
      color: 'text-secondary',
    }),
    options.control,
  ];
  if (options.hint) {
    children.push(
      text({
        key: `${options.key}-hint`,
        text: options.hint,
        textStyle: 'caption',
        color: 'text-tertiary',
      }),
    );
  }
  return stack({ key: options.key, axis: 'vertical', spacing: 'space-8', children });
}

/**
 * A small pill of text — badges, counts, category chips in their read-only form.
 *
 * `tone` chooses which token pair fills it, so "accent pill" and "neutral pill"
 * cannot drift apart across pages.
 */
export function pill(options: {
  key: string;
  label: TextValue;
  tone?: 'accent' | 'neutral' | 'onFill';
  action?: string;
}): Element {
  const tone = options.tone ?? 'neutral';
  const background: Token =
    tone === 'accent' ? 'accent' : tone === 'onFill' ? 'bg-surface' : 'fill-secondary';
  const color: Token = tone === 'accent' ? 'text-on-fill' : 'text-primary';

  return stack({
    key: options.key,
    axis: 'horizontal',
    background,
    radius: 'radius-pill',
    padding: { top: 'space-6', leading: 'space-10', bottom: 'space-6', trailing: 'space-10' },
    ...(options.action ? { action: options.action } : {}),
    children: [text({ key: `${options.key}-label`, text: options.label, textStyle: 'caption', color, maxLines: 1 })],
  });
}

/**
 * A page header: optional back chevron, a title, optional trailing action.
 *
 * The hit target, the gap and the tap behaviour are decided once. A page cannot
 * accidentally ship a header whose back button is 20 px tall on one screen and
 * 44 on another.
 */
export function pageHeader(options: {
  key?: string;
  title: TextValue;
  onBack?: string;
  trailing?: Element;
  /** Draw a hairline under the header. */
  divider?: boolean;
}): Element {
  const key = options.key ?? 'header';
  const children: Element[] = [];

  if (options.onBack) {
    children.push(
      icon({
        key: 'back',
        icon: 'back',
        size: 'size-icon-bar',
        color: 'text-primary',
        action: options.onBack,
        hitSize: 'size-control',
      }),
    );
  }

  children.push(
    text({ key: 'title', text: options.title, textStyle: 'headline', color: 'text-primary', maxLines: 1, grow: true }),
  );

  if (options.trailing) children.push(options.trailing);

  const header = stack({
    key,
    axis: 'horizontal',
    crossAlignment: 'center',
    spacing: 'space-12',
    padding: { top: 'space-12', leading: 'space-20', bottom: 'space-12', trailing: 'space-20' },
    children,
  });

  if (!options.divider) return header;

  return stack({
    key: `${key}-wrap`,
    axis: 'vertical',
    children: [header, dividerLine({ key: `${key}-line` })],
  });
}

/** A hairline. Named so nobody reaches for `image` or a 1 px stack. */
export function dividerLine(options: { key?: string; color?: Token } = {}): Element {
  return stack({
    key: options.key ?? 'divider',
    axis: 'vertical',
    height: 'stroke-hairline',
    background: options.color ?? 'separator',
    children: [],
  });
}

/**
 * A list row: leading visual, a title and subtitle column, optional trailing.
 *
 * This is the single most-copied block in a real app. Here the text stack, the
 * gap, the truncation and the hit target are fixed, so a change to "rows are
 * taller now" is one edit rather than one per product type.
 */
export function listRow(options: {
  key: string;
  leading?: Element;
  title: TextValue;
  subtitle?: TextValue;
  trailing?: Element;
  action?: string;
}): Element {
  const lines: Element[] = [
    text({ key: 'title', text: options.title, textStyle: 'row-title', color: 'text-primary', maxLines: 1 }),
  ];
  if (options.subtitle) {
    lines.push(
      text({ key: 'subtitle', text: options.subtitle, textStyle: 'caption', color: 'text-secondary', maxLines: 2 }),
    );
  }

  const children: Element[] = [];
  if (options.leading) children.push(options.leading);
  children.push(stack({ key: 'lines', axis: 'vertical', spacing: 'space-4', grow: true, children: lines }));
  if (options.trailing) children.push(options.trailing);

  return stack({
    key: options.key,
    axis: 'horizontal',
    crossAlignment: 'center',
    spacing: 'space-12',
    padding: { top: 'space-12', leading: 'space-20', bottom: 'space-12', trailing: 'space-20' },
    ...(options.action ? { action: options.action } : {}),
    children,
  });
}

/**
 * A row of secondary text with the value emphasised on the right.
 *
 * Receipts, summaries, settings — anywhere "label … value" appears, it should
 * appear the same way.
 */
export function keyValueRow(options: {
  key: string;
  label: TextValue;
  value: TextValue;
  tone?: 'default' | 'accent';
}): Element {
  return stack({
    key: options.key,
    axis: 'horizontal',
    crossAlignment: 'center',
    spacing: 'space-8',
    children: [
      text({ key: 'label', text: options.label, textStyle: 'body', color: 'text-secondary', maxLines: 1, grow: true }),
      text({
        key: 'value',
        text: options.value,
        textStyle: 'row-title',
        color: options.tone === 'accent' ? 'accent' : 'text-primary',
        maxLines: 1,
      }),
    ],
  });
}

/**
 * A horizontal chip selector.
 *
 * Chips are the worst offender for copy-paste drift: the selected/unselected
 * token pair, the tap action and the gap all have to match, and they are easy to
 * get subtly different on the third screen. Here the mapping is written once.
 */
export function chipGroup(options: {
  key: string;
  items: Array<{ id: string; label: TextValue }>;
  selected: string;
  /** Action id prefix; the id is appended after a colon. */
  actionPrefix: string;
}): Element {
  return stack({
    key: options.key,
    axis: 'horizontal',
    spacing: 'space-8',
    children: options.items.map((item) =>
      stack({
        key: `${options.key}-${item.id}`,
        axis: 'horizontal',
        background: item.id === options.selected ? 'accent' : 'fill-secondary',
        radius: 'radius-pill',
        padding: { top: 'space-8', leading: 'space-14', bottom: 'space-8', trailing: 'space-14' },
        hitSize: 'size-chip',
        action: `${options.actionPrefix}:${item.id}`,
        children: [
          text({
            key: 'label',
            text: item.label,
            textStyle: 'label',
            color: item.id === options.selected ? 'text-on-fill' : 'text-secondary',
            maxLines: 1,
          }),
        ],
      }),
    ),
  });
}

/** A vertical rhythm helper: children stacked with one consistent gap. */
export function section(options: {
  key: string;
  children: Element[];
  spacing?: Token;
  grow?: boolean;
}): Element {
  return stack({
    key: options.key,
    axis: 'vertical',
    spacing: options.spacing ?? 'space-16',
    ...(options.grow ? { grow: true } : {}),
    children: options.children,
  });
}

/** A flexible gap. Named so `spacer` is not re-derived with a magic height. */
export function gap(key = 'gap'): Element {
  return spacer({ key, grow: true });
}
