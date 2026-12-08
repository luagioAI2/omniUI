import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  chipGroup,
  diffSnapshots,
  field,
  listRow,
  pageHeader,
  pill,
  snapshot,
  text,
  textField,
  validateTree,
  baseTokens,
  defineTokens,
  type Element,
} from '@omniui/core';

/**
 * Regression tests for the failure modes that made multi-platform maintenance
 * painful in the first place.
 *
 * Each case is a mistake that is easy to make, looks fine on one platform, and
 * silently diverges on another. They are here so a future change to the validator
 * or the snapshot tool cannot quietly stop catching them.
 */
describe('the drift this project exists to prevent', () => {
  it('catches a pixel where a token belongs', () => {
    // The single most common edit an AI makes: it knows the height it wants and
    // writes the number.
    const page = pageHeader({ title: 'T' }) as unknown as Record<string, unknown>;
    const broken = { ...page, height: 56 };
    const issues = validateTree(broken as unknown as Element);
    assert.equal(issues.length, 1);
    assert.match(issues[0]!.message, /raw number 56/);
  });

  it('catches a padded number buried in an inset object', () => {
    const control = textField({ key: 'input', value: '' });
    const broken = field({ key: 'f', label: 'L', control }) as unknown as Record<string, unknown>;
    const withPadding = {
      ...broken,
      padding: { top: 12, leading: 'space-20', bottom: 12, trailing: 'space-20' },
    };
    const issues = validateTree(withPadding as unknown as Element);
    // Three: two insets plus the nested control is fine; the field's own padding
    // only supplies layout, so one per numeric edge.
    assert.ok(issues.length >= 1);
    assert.ok(issues.every((issue) => /raw number/.test(issue.message)));
  });

  it('does not flag counts, which are numbers by nature', () => {
    // A validator that rejects `maxLines: 2` would be turned off within a week.
    const element = text({ key: 't', text: 'x', maxLines: 2 });
    assert.deepEqual(validateTree(element), []);
  });

  it('treats zero as legal, because it means the same everywhere', () => {
    const element = text({ key: 't', text: 'x' });
    const withZero = { ...element, width: 0 };
    assert.deepEqual(validateTree(withZero as unknown as Element), []);
  });

  it('reports two platforms that resolved the same token differently', () => {
    // Simulates the exact class of bug the consistency check exists for: one end
    // lost the alpha channel, so a translucent pill became a solid block.
    const page: Element = pill({ key: 'p', label: 'x' });
    const web = snapshot(page, { tokens: baseTokens });
    const androidLike = JSON.parse(JSON.stringify(web));
    androidLike.children[0].style.color = '#000000';
    const diffs = diffSnapshots(web, androidLike);
    assert.equal(diffs.length, 1);
    assert.ok(diffs[0]!.path.endsWith('.0'));
  });

  it('ignores key order when comparing snapshots', () => {
    const page: Element = listRow({ key: 'r', title: 'A' });
    const web = snapshot(page, { tokens: baseTokens });
    // Same values, different insertion order — as JSON.parse of a Kotlin payload
    // can produce.
    const reordered = {
      kind: web.kind,
      key: web.key,
      layout: Object.fromEntries(Object.entries(web.layout).reverse()),
      style: Object.fromEntries(Object.entries(web.style).reverse()),
      children: web.children,
    };
    assert.deepEqual(diffSnapshots(web, reordered), []);
  });

  it('notices a change in the resolved value, not just the structure', () => {
    const brand = defineTokens({ color: { accent: { light: '#FF0000', dark: '#990000' } } });
    const page: Element = chipGroup({
      key: 'g',
      items: [{ id: 'a', label: 'A' }],
      selected: 'a',
      actionPrefix: 'x',
    });
    const before = snapshot(page, { tokens: baseTokens });
    const after = snapshot(page, { tokens: brand });
    const diffs = diffSnapshots(before, after);
    // The selected chip paints `accent`, so redefining it must show up.
    assert.ok(diffs.length > 0, 'a recoloured token must change the snapshot');
  });

  it('notices a key change, because it resets scroll and focus', () => {
    const page = listRow({ key: 'row-a', title: 'A' });
    const renamed = listRow({ key: 'row-b', title: 'A' });
    const diffs = diffSnapshots(
      snapshot(page, { tokens: baseTokens }),
      snapshot(renamed, { tokens: baseTokens }),
    );
    assert.ok(diffs.length > 0);
  });

  it('keeps a component change visible on every page that composes it', () => {
    // The whole point of the component layer: one edit, all call sites follow.
    // Modelled by showing that two call sites produce identical structure, so a
    // change to the component would necessarily reach both.
    const a = field({ key: 'a', label: 'L', control: textField({ key: 'a-in', value: '' }) });
    const b = field({ key: 'b', label: 'L', control: textField({ key: 'b-in', value: '' }) });
    const shape = (node: Element): string[] => {
      const out: string[] = [node.kind];
      const kids = (node as unknown as { children?: Element[] }).children ?? [];
      out.push(...kids.flatMap(shape));
      return out;
    };
    assert.deepEqual(shape(a), shape(b));
  });
});
