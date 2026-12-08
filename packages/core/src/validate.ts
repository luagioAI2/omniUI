import type { Element } from './element.js';
import { ELEMENT_SCHEMA } from './schema.js';

export interface Issue {
  /** JSON-ish path to the offending node, e.g. `root.children[2]`. */
  path: string;
  message: string;
}

export interface ValidateOptions {
  /**
   * Report a single issue when the tree has more nodes than this. A frame is
   * rebuilt every interaction, so an accidentally unvirtualised list of 10 000
   * rows is not a slow render — it is a frozen app. Catching it in development
   * is much cheaper than catching it on a phone.
   */
  maxNodes?: number;
  /** Report a single issue when nesting is deeper than this. */
  maxDepth?: number;
  /**
   * Reject raw numbers where a design token belongs.
   *
   * This is the rule that keeps two platforms equivalent. `height: 44` means 44
   * CSS pixels on the Web and 44 platform points on iOS, and 44dp on Android —
   * three different physical sizes from one number. A token means the same thing
   * everywhere because each renderer resolves it in its own unit system.
   *
   * On by default in development; can be turned off for a one-off measurement
   * but never for a committed page.
   */
  strictTokens?: boolean;
}

export const DEFAULT_LIMITS = { maxNodes: 4000, maxDepth: 60 } as const;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/**
 * Props measured in layout units. A raw number here is a multi-platform bug, so
 * these are the props the strict rule inspects.
 *
 * Deliberately excludes everything else: `maxLines`, `rowCount` and `reveal` are
 * counts, not lengths, and rejecting those would train people to disable the
 * check.
 */
const LENGTH_PROPS = new Set(['width', 'height', 'minHeight']);

/** Token-typed props whose value must never be a number at all. */
const TOKEN_PROPS = new Set([
  'spacing',
  'radius',
  'hitSize',
  'size',
  'thickness',
  'estimatedRowHeight',
  'opacity',
  'background',
  'pressedBackground',
  'color',
  'placeholderColor',
  'trackColor',
  'knobColor',
  'textStyle',
  'shadow',
  'stroke',
]);

const INSET_PROPS = new Set(['top', 'leading', 'bottom', 'trailing']);

/** The token families worth suggesting when someone writes a raw number. */
const SUGGESTIONS: Record<string, string> = {
  width: 'size-control / size-icon-sm / size-hero',
  height: 'size-control / size-hero / size-row',
  minHeight: 'size-control',
  spacing: 'space-4 … space-24',
  radius: 'radius-card / radius-pill / radius-tile',
  hitSize: 'size-control',
  size: 'size-icon-sm / size-spinner-page',
  thickness: 'stroke-hairline',
  estimatedRowHeight: 'size-row / size-row-product',
};

/**
 * Structural validation of an element tree.
 *
 * Run it in development, on the first frame of every page: it catches the
 * mistakes that are otherwise invisible — a typo'd `kind` (renders nothing),
 * duplicate sibling `key`s (breaks diffing, so scroll and focus jump), and raw
 * pixel values (which quietly diverge between platforms).
 */
export function validateTree(root: Element, path = 'root', options: ValidateOptions = {}): Issue[] {
  const issues: Issue[] = [];
  const maxNodes = options.maxNodes ?? DEFAULT_LIMITS.maxNodes;
  const maxDepth = options.maxDepth ?? DEFAULT_LIMITS.maxDepth;
  const strict = options.strictTokens ?? true;
  let nodeCount = 0;
  let deepest = 0;
  let overBudget = false;

  const complainRawNumber = (nodePath: string, kind: string, prop: string, value: unknown): void => {
    const suggestion = SUGGESTIONS[prop];
    issues.push({
      path: nodePath,
      message:
        `"${kind}.${prop}" uses the raw number ${String(value)}. ` +
        `Use a design token${suggestion ? ` (try ${suggestion})` : ''} — a bare number ` +
        `means a different physical size on each platform, which is exactly the drift this ` +
        `framework exists to prevent.`,
    });
  };

  const visit = (node: unknown, nodePath: string, depth: number): void => {
    if (overBudget) return;
    nodeCount += 1;
    if (depth > deepest) deepest = depth;
    if (nodeCount > maxNodes) {
      overBudget = true;
      return;
    }

    if (!isObject(node)) {
      issues.push({ path: nodePath, message: `expected an element, got ${typeof node}` });
      return;
    }

    const kind = node['kind'];
    if (typeof kind !== 'string') {
      issues.push({ path: nodePath, message: 'missing "kind"' });
      return;
    }

    const spec = ELEMENT_SCHEMA[kind as keyof typeof ELEMENT_SCHEMA];
    if (!spec) {
      issues.push({
        path: nodePath,
        message: `unknown kind "${kind}" (allowed: ${Object.keys(ELEMENT_SCHEMA).join(', ')})`,
      });
      return;
    }

    if (typeof node['key'] !== 'string' || node['key'].length === 0) {
      issues.push({ path: nodePath, message: `"${kind}" needs a non-empty "key"` });
    }

    for (const [prop, propSpec] of Object.entries(spec.props)) {
      if (propSpec.required && node[prop] === undefined) {
        issues.push({ path: nodePath, message: `"${kind}" is missing required prop "${prop}"` });
      }
      const values = propSpec.values;
      const value = node[prop];
      if (values && typeof value === 'string' && !values.includes(value)) {
        issues.push({
          path: nodePath,
          message: `"${kind}.${prop}" = "${value}" is not one of ${values.join(' | ')}`,
        });
      }
    }

    if (strict) {
      for (const prop of LENGTH_PROPS) {
        const value = node[prop];
        if (typeof value === 'number' && value !== 0) {
          complainRawNumber(nodePath, kind, prop, value);
        }
      }
      for (const prop of TOKEN_PROPS) {
        const value = node[prop];
        if (typeof value === 'number') {
          complainRawNumber(nodePath, kind, prop, value);
        }
      }
      const padding = node['padding'];
      if (isObject(padding)) {
        for (const edge of INSET_PROPS) {
          const value = padding[edge];
          if (typeof value === 'number') {
            complainRawNumber(`${nodePath}.padding`, kind, edge, value);
          }
        }
      }
    }

    const children = node['children'];
    if (Array.isArray(children)) {
      const seen = new Set<string>();
      children.forEach((child, index) => {
        const childPath = `${nodePath}.children[${index}]`;
        if (isObject(child) && typeof child['key'] === 'string') {
          if (seen.has(child['key'])) {
            issues.push({
              path: childPath,
              message: `duplicate sibling key "${child['key']}" — diffing will reuse the wrong node`,
            });
          }
          seen.add(child['key']);
        }
        visit(child, childPath, depth + 1);
      });
    } else if (spec.container && spec.props['children']?.required) {
      issues.push({ path: nodePath, message: `"${kind}" needs a "children" array` });
    }

    const rows = node['rows'];
    if (kind === 'lazyList' && Array.isArray(rows)) {
      rows.forEach((row, index) => {
        const rowPath = `${nodePath}.rows[${index}]`;
        if (!isObject(row)) {
          issues.push({ path: rowPath, message: 'row must be { index, element }' });
          return;
        }
        if (typeof row['index'] !== 'number') {
          issues.push({ path: rowPath, message: 'row.index must be a number' });
        }
        visit(row['element'], `${rowPath}.element`, depth + 1);
      });
    }
  };

  visit(root, path, 0);

  if (overBudget) {
    issues.push({
      path,
      message:
        `frame has more than ${maxNodes} elements — virtualise the list with \`lazyList\` ` +
        `or split the page (validation stopped early)`,
    });
  } else if (deepest > maxDepth) {
    issues.push({
      path,
      message: `frame nests ${deepest} levels deep, limit is ${maxDepth} — flatten the layout`,
    });
  }

  return issues;
}

export function formatIssues(issues: Issue[]): string {
  return issues.map((issue) => `  ${issue.path}: ${issue.message}`).join('\n');
}

/** Throws on the first frame with issues. Use in development only. */
export function assertValid(root: Element, label = 'frame', options: ValidateOptions = {}): void {
  const issues = validateTree(root, 'root', options);
  if (issues.length > 0) {
    throw new Error(`OmniUI ${label} is invalid:\n${formatIssues(issues)}`);
  }
}
