/**
 * Cross-platform equivalence snapshots.
 *
 * The question this answers: "if the page changes, do the two ends still agree?"
 *
 * It does *not* compare pixels. Web lays out with flexbox and Android with
 * LinearLayout; their geometry legitimately differs by a subpixel or by how a
 * text run wraps. Comparing renders would produce a test that fails for unhelpful
 * reasons and gets deleted.
 *
 * What must match is the *intent both renderers read*: the kind of every node,
 * its resolved token values, its layout fields, and the structure. If those agree,
 * each platform is doing the same thing in its own unit system — which is the only
 * definition of "equivalent" that survives contact with two layout engines.
 *
 * A snapshot therefore captures:
 *   - structure: node kinds, keys, nesting, sibling order
 *   - semantics: resolved colours (light + dark), lengths, radii, font metrics
 *   - layout: axis, spacing, alignment, grow/shrink, explicit sizes
 *
 * Anything that differs between the two ends is a bug in one of them, not in the
 * test.
 */
import { TokenResolver, baseTokens, type Tokens } from './tokens.js';
import type { Element } from './element.js';

/** One node, reduced to what both renderers must agree on. */
export interface SnapshotNode {
  kind: string;
  key: string;
  /** Resolved layout inputs, in logical units. */
  layout: Record<string, string | number | boolean>;
  /** Resolved token values, with colour pairs collapsed to their light value. */
  style: Record<string, string | number>;
  children: SnapshotNode[];
}

/** Names that are layout, not paint. Kept separate so a diff reads clearly. */
const LAYOUT_PROPS = [
  'axis',
  'spacing',
  'mainAlignment',
  'crossAlignment',
  'overlayAlignment',
  'grow',
  'shrink',
  'textAlignment',
  'maxLines',
  'rowCount',
  'fit',
] as const;

const LENGTH_PROPS = ['width', 'height', 'minHeight'] as const;
const PAINT_PROPS = ['background', 'color', 'radius', 'opacity', 'shadow', 'stroke', 'hitSize', 'size'] as const;

export interface SnapshotOptions {
  tokens?: Tokens;
  scheme?: 'light' | 'dark';
  /**
   * Resolve lengths to numbers, as a device would. Off by default so a snapshot
   * records what the page *said* rather than what one density made of it.
   */
  resolveLengths?: boolean;
}

/**
 * Build a comparable snapshot of one element tree.
 *
 * Keys are included because a key change is a behavioural change: it resets
 * scroll, breaks focus and re-creates the node. Two ends that disagree about keys
 * are not equivalent even if they look identical once.
 */
export function snapshot(root: Element, options: SnapshotOptions = {}): SnapshotNode {
  const resolver = new TokenResolver(options.tokens ?? baseTokens);
  const scheme = options.scheme ?? 'light';
  const resolveLengths = options.resolveLengths ?? false;

  const visit = (node: Element): SnapshotNode => {
    const record = node as unknown as Record<string, unknown>;
    const layoutOut: Record<string, string | number | boolean> = {};
    const styleOut: Record<string, string | number> = {};

    for (const prop of LAYOUT_PROPS) {
      const value = record[prop];
      if (value === undefined) continue;
      // `spacing` is a length token like any other; resolve it under the same
      // flag so both ends report numbers rather than one number and one name.
      // `spacing` is a length token like any other: resolve it under the same flag
      // so both ends report numbers rather than one number and one name.
      if (prop === 'spacing' && typeof value === 'string') {
        layoutOut[prop] = resolveLengths ? (resolver.length(value) ?? value) : value;
        continue;
      }
      layoutOut[prop] = value as string | number | boolean;
    }

    for (const prop of LENGTH_PROPS) {
      const value = record[prop];
      if (value === undefined) continue;
      if (typeof value === 'number') {
        // A raw number is already a cross-platform hazard; record it verbatim so
        // the validator's complaint and the snapshot agree on what was written.
        layoutOut[prop] = value;
      } else {
        const key = String(value);
        layoutOut[prop] = resolveLengths ? (resolver.length(key) ?? key) : key;
      }
    }

    for (const prop of PAINT_PROPS) {
      const value = record[prop];
      if (value === undefined) continue;
      if (prop === 'background' || prop === 'color') {
        const colour = resolver.color(String(value), scheme) ?? String(value);
        styleOut[prop] = colour;
      } else if (prop === 'radius' || prop === 'stroke' || prop === 'hitSize' || prop === 'size') {
        const key = String(value);
        // `size` and friends resolve to logical units so both ends compare numbers.
        styleOut[prop] = resolveLengths ? (resolver.length(key) ?? key) : key;
      } else {
        styleOut[prop] = String(value);
      }
    }

    const padding = record['padding'] as Record<string, unknown> | undefined;
    if (padding) {
      const edges: string[] = [];
      for (const edge of ['top', 'leading', 'bottom', 'trailing'] as const) {
        const value = padding[edge];
        if (value === undefined) continue;
        const resolved = typeof value === 'number'
          ? value
          : resolveLengths
            ? resolver.length(String(value)) ?? String(value)
            : String(value);
        edges.push(`${edge}=${formatNumber(resolved)}`);
      }
      if (edges.length > 0) layoutOut['padding'] = edges.join(',');
    }

    const textStyle = record['textStyle'];
    if (typeof textStyle === 'string') {
      const font = resolver.font(textStyle);
      styleOut['font'] = `${font.size}/${font.weight}/${font.lineHeight}`;
    }

    /*
     * Fill in the default foreground, so both ends report the colour that will
     * actually be painted rather than "absent" on one side and "#111322" on the
     * other. A comparison that has to special-case absence is a comparison that
     * misses real differences.
     */
    if ((node.kind === 'text' || node.kind === 'icon' || node.kind === 'button') && styleOut['color'] === undefined) {
      const fallback = resolver.color('text-primary', scheme);
      if (fallback) styleOut['color'] = fallback;
    }
    if (node.kind === 'button' && styleOut['role'] === undefined) {
      const role = record['role'];
      styleOut['role'] = typeof role === 'string' ? role : 'standard';
    }

    const children = (record['children'] as Element[] | undefined) ?? [];
    const rows = record['rows'] as Array<{ index: number; element: Element }> | undefined;
    const rowNodes = rows ? rows.map((row) => visit(row.element)) : [];

    return {
      kind: node.kind,
      key: node.key,
      // Sorted so two equivalent trees always serialise identically; otherwise a
      // diff reports key order as a difference.
      layout: sortKeys(layoutOut),
      style: sortKeys(styleOut),
      children: [...children.map(visit), ...rowNodes],
    };
  };

  return visit(root);
}

/**
 * Serialises a record with sorted keys.
 *
 * Key order is a property of the programming language, not of the design, so two
 * equivalent trees can serialise in different orders (Kotlin's JSONObject sorts
 * nothing; JS object literal order depends on insertion). Normalising here keeps
 * the diff about values.
 */
const stable = (input: Record<string, unknown>): string => {
  const keys = Object.keys(input).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${JSON.stringify(normalize(input[key]))}`).join(',')}}`;
};

/**
 * Collapses cosmetic differences in a value before comparison.
 *
 * CSS writes `rgba(76,91,255,0.10)` and Kotlin writes `rgba(76,91,255,0.1)`; both
 * describe the same colour. Normalising the alpha keeps the diff about meaning.
 */
const normalize = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  return value.replace(/rgba\((\d+,\d+,\d+),([0-9.]+)\)/, (_match, rgb: string, alpha: string) => {
    const parsed = Number(alpha);
    return Number.isNaN(parsed) ? value : `rgba(${rgb},${trimZero(parsed)})`;
  });
};

const trimZero = (value: number): string => String(Number(value.toFixed(3)));

/** A single-line-per-node rendering, so a failing diff points at one node. */
export function flatten(node: SnapshotNode, path = 'root'): Array<[string, string]> {
  const line =
    `${node.kind}(${node.key}) layout=${stable(node.layout as unknown as Record<string, unknown>)} ` +
    `style=${stable(node.style as unknown as Record<string, unknown>)}`;
  const out: Array<[string, string]> = [[path, line]];
  node.children.forEach((child, index) => {
    out.push(...flatten(child, `${path}.${index}`));
  });
  return out;
}

export interface SnapshotDiff {
  path: string;
  before?: string;
  after?: string;
}

/** Structural comparison, reporting the first divergence per path. */
export function diffSnapshots(before: SnapshotNode, after: SnapshotNode): SnapshotDiff[] {
  const left = new Map(flatten(before));
  const right = new Map(flatten(after));
  const diffs: SnapshotDiff[] = [];

  for (const [path, line] of left) {
    const other = right.get(path);
    if (other === undefined) diffs.push({ path, before: line });
    else if (other !== line) diffs.push({ path, before: line, after: other });
  }
  for (const [path, line] of right) {
    if (!left.has(path)) diffs.push({ path, after: line });
  }
  return diffs;
}

/** Integer-valued floats print without a trailing `.0`, matching Kotlin's output. */
function formatNumber(value: string | number): string {
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : String(value);
  return value;
}

function sortKeys<T extends string | number | boolean>(input: Record<string, T>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const key of Object.keys(input).sort()) out[key] = input[key] as T;
  return out;
}
