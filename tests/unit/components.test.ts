import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  chipGroup,
  dividerLine,
  field,
  gap,
  keyValueRow,
  listRow,
  pageHeader,
  pill,
  section,
  text,
  validateTree,
  type Element,
} from '@omniui/core';

/**
 * Wrap a component's output the way a page would, so validation sees a real root.
 */
const asRoot = (element: Element): Element => element;

/**
 * Elements are a discriminated union: only containers carry `children`. This
 * narrows for the assertions without pretending every node is a container.
 */
const kids = (node: Element | undefined): Element[] => {
  if (!node) return [];
  const record = node as unknown as { children?: Element[] };
  return Array.isArray(record.children) ? record.children : [];
};

const walk = (node: Element, visit: (node: Element) => void): void => {
  visit(node);
  for (const child of kids(node)) walk(child, visit);
};

describe('components', () => {
  it('field renders a label above its control', () => {
    const control = text({ key: 'ctl', text: '' });
    const element = field({ key: 'name', label: '姓名', control });
    assert.equal(element.kind, 'stack');
    assert.equal(kids(element).length, 2);
    assert.equal(kids(element)[0]?.key, 'name-label');
    assert.equal((kids(element)[0] as { textStyle?: string }).textStyle, 'label');
    assert.equal(kids(element)[1]?.key, 'ctl');
  });

  it('field adds a hint only when asked', () => {
    const control = text({ key: 'ctl', text: '' });
    assert.equal(kids(field({ key: 'a', label: 'L', control })).length, 2);
    assert.equal(kids(field({ key: 'b', label: 'L', control, hint: 'h' })).length, 3);
  });

  it('pill switches the token pair with its tone', () => {
    const neutral = pill({ key: 'n', label: 'x' });
    const accent = pill({ key: 'a', label: 'x', tone: 'accent' });
    assert.equal(neutral.background, 'fill-secondary');
    assert.equal(accent.background, 'accent');
    const accentLabel = kids(accent)[0] as { color?: string };
    assert.equal(accentLabel.color, 'text-on-fill');
  });

  it('pageHeader omits the chevron when there is nowhere to go back to', () => {
    const root = pageHeader({ title: '首页' });
    const kinds = kids(root).map((child) => child.key);
    assert.deepEqual(kinds, ['title']);
  });

  it('pageHeader includes a tappable back icon when onBack is given', () => {
    const root = pageHeader({ title: '详情', onBack: 'back' });
    const back = kids(root)[0] as { kind: string; action?: string; hitSize?: string };
    assert.equal(back.kind, 'icon');
    assert.equal(back.action, 'back');
    // The hit target is what makes a 24px chevron usable with a thumb.
    assert.equal(back.hitSize, 'size-control');
  });

  it('pageHeader wraps and draws a hairline when divider is set', () => {
    const root = pageHeader({ title: 'T', divider: true });
    assert.equal(kids(root).length, 2);
    const line = kids(root)[1] as { kind: string; height?: string };
    assert.equal(line.kind, 'stack');
    assert.equal(line.height, 'stroke-hairline');
  });

  it('listRow puts the text column in a growing stack so trailing content stays right', () => {
    const row = listRow({
      key: 'row',
      title: '商品',
      subtitle: '副标题',
      trailing: text({ key: 'price', text: '¥99' }),
    });
    const lines = kids(row)[0];
    assert.equal((lines as { grow?: boolean }).grow, true);
    assert.equal(kids(lines).length, 2);
    assert.equal(kids(row).length, 2);
  });

  it('chipGroup marks exactly one chip as selected', () => {
    const group = chipGroup({
      key: 'cats',
      items: [
        { id: 'all', label: '全部' },
        { id: 'digital', label: '数码' },
      ],
      selected: 'digital',
      actionPrefix: 'cat',
    });
    const chips = kids(group);
    assert.equal(chips.length, 2);
    assert.equal(chips[0]?.background, 'fill-secondary');
    assert.equal(chips[1]?.background, 'accent');
    assert.equal(chips[1]?.action, 'cat:digital');
  });

  it('keyValueRow grows the label so the value sits at the trailing edge', () => {
    const row = keyValueRow({ key: 'kv', label: '合计', value: '¥120' });
    const label = kids(row)[0] as { grow?: boolean };
    assert.equal(label.grow, true);
  });

  it('gap is a growing spacer', () => {
    const element = gap('g');
    assert.equal(element.kind, 'spacer');
    assert.equal(element.grow, true);
  });

  it('section defaults to one consistent gap', () => {
    const element = section({ key: 's', children: [text({ key: 'a', text: 'x' })] });
    assert.equal((element as { spacing?: string }).spacing, 'space-16');
  });
});

describe('component output passes strict validation', () => {
  const samples: Array<[string, Element]> = [
    ['field', field({ key: 'f', label: 'L', control: text({ key: 'c', text: '' }) })],
    ['pill', pill({ key: 'p', label: 'x', tone: 'accent' })],
    ['pageHeader', pageHeader({ title: 'T', onBack: 'back', divider: true })],
    ['listRow', listRow({ key: 'r', title: 'A', subtitle: 'B' })],
    ['keyValueRow', keyValueRow({ key: 'k', label: 'L', value: 'V' })],
    [
      'chipGroup',
      chipGroup({ key: 'g', items: [{ id: 'a', label: 'A' }], selected: 'a', actionPrefix: 'x' }),
    ],
    ['dividerLine', dividerLine({ key: 'd' })],
  ];

  for (const [name, element] of samples) {
    it(`${name} uses no raw numbers`, () => {
      const issues = validateTree(asRoot(element));
      assert.deepEqual(issues, [], issues.map((issue) => issue.message).join(' | '));
    });
  }

  it('every component only references tokens that exist', () => {
    // A component pointing at a missing token would render nothing on every
    // platform at once — the exact failure this layer is meant to prevent.
    const known = new Set([
      'space-4', 'space-6', 'space-8', 'space-10', 'space-12', 'space-14', 'space-16', 'space-20',
      'radius-pill', 'size-chip', 'size-control', 'size-icon-bar', 'stroke-hairline',
    ]);
    const tokenProps = ['spacing', 'radius', 'hitSize', 'height', 'padding'];
    for (const [name, element] of samples) {
      walk(element, (node) => {
        const record = node as unknown as Record<string, unknown>;
        for (const prop of tokenProps) {
          const value = record[prop];
          if (typeof value === 'string' && value.startsWith('space-') || value === 'radius-pill') {
            assert.ok(known.has(value), `${name}: unknown token ${String(value)}`);
          }
        }
      });
    }
  });
});
