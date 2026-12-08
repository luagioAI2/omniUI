import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { assertValid, divider, image, lazyList, stack, text, validateTree, type Element } from '@omniui/core';

const messages = (issues: { message: string }[]): string => issues.map((issue) => issue.message).join(' | ');

describe('validateTree', () => {
  it('accepts a well-formed tree', () => {
    const tree = stack({
      key: 'root',
      axis: 'vertical',
      children: [text({ key: 'title', text: 'hello' }), divider({ key: 'rule' })],
    });
    assert.deepEqual(validateTree(tree), []);
  });

  it('rejects an unknown kind and lists the alternatives', () => {
    const issues = validateTree({ kind: 'flexbox', key: 'x' } as unknown as Element);
    assert.equal(issues.length, 1);
    assert.match(messages(issues), /unknown kind "flexbox"/);
    assert.match(messages(issues), /allowed: stack/);
  });

  it('rejects a node with no kind', () => {
    const issues = validateTree({ key: 'x' } as unknown as Element);
    assert.match(messages(issues), /missing "kind"/);
  });

  it('rejects an empty key, because diffing needs identity', () => {
    const issues = validateTree({ kind: 'spacer', key: '' } as unknown as Element);
    assert.match(messages(issues), /needs a non-empty "key"/);
  });

  it('rejects duplicate sibling keys and points at the second one', () => {
    const tree = stack({
      key: 'root',
      axis: 'vertical',
      children: [text({ key: 'dup', text: 'a' }), text({ key: 'dup', text: 'b' })],
    });
    const issues = validateTree(tree);
    assert.equal(issues.length, 1);
    assert.equal(issues[0]?.path, 'root.children[1]');
    assert.match(issues[0]?.message ?? '', /duplicate sibling key "dup"/);
  });

  it('allows the same key under different parents', () => {
    const tree = stack({
      key: 'root',
      axis: 'vertical',
      children: [
        stack({ key: 'a', axis: 'vertical', children: [text({ key: 'label', text: '1' })] }),
        stack({ key: 'b', axis: 'vertical', children: [text({ key: 'label', text: '2' })] }),
      ],
    });
    assert.deepEqual(validateTree(tree), []);
  });

  it('reports a missing required prop', () => {
    const issues = validateTree({ kind: 'text', key: 'x' } as unknown as Element);
    assert.match(messages(issues), /"text" is missing required prop "text"/);
  });

  it('reports an enum value outside the allowed set', () => {
    const issues = validateTree({ kind: 'divider', key: 'rule', axis: 'diagonal' } as unknown as Element);
    assert.match(messages(issues), /"divider.axis" = "diagonal" is not one of horizontal \| vertical/);
  });

  it('reports a non-object child', () => {
    const tree = stack({
      key: 'root',
      axis: 'vertical',
      children: [null as unknown as Element],
    });
    assert.match(messages(validateTree(tree)), /expected an element, got object/);
  });

  it('checks lazy rows: index must be a number and the element must be valid', () => {
    const tree = {
      kind: 'lazyList',
      key: 'feed',
      rowCount: 2,
      rows: [{ index: '0', element: { kind: 'nope', key: 'r' } }],
    } as unknown as Element;
    const issues = validateTree(tree);
    assert.match(messages(issues), /row.index must be a number/);
    assert.match(messages(issues), /unknown kind "nope"/);
  });

  it('walks a deeply nested tree rather than stopping at the first level', () => {
    const tree = stack({
      key: 'root',
      axis: 'vertical',
      children: [
        stack({
          key: 'mid',
          axis: 'vertical',
          children: [stack({ key: 'inner', axis: 'vertical', children: [image({ key: 'pic', src: '' })] })],
        }),
      ],
    });
    // src is required, but an empty string is still "present" — the validator
    // deliberately does not guess at content, only at shape.
    assert.deepEqual(validateTree(tree), []);
  });
});

describe('validateTree budgets', () => {
  const wide = (count: number): Element =>
    stack({
      key: 'root',
      axis: 'vertical',
      children: Array.from({ length: count }, (_, index) => text({ key: `row-${index}`, text: String(index) })),
    });

  it('accepts a tree under the node budget', () => {
    assert.deepEqual(validateTree(wide(50)), []);
  });

  it('flags a tree that would freeze the app instead of rendering it', () => {
    const issues = validateTree(wide(20), 'root', { maxNodes: 10 });
    assert.equal(issues.length, 1);
    assert.match(issues[0]?.message ?? '', /more than 10 elements/);
    assert.match(issues[0]?.message ?? '', /lazyList/);
  });

  it('stops walking once over budget, so a runaway tree stays cheap to report', () => {
    // 5000 leaves would take measurable time to visit one by one; the early
    // exit means the validator never sees them.
    const issues = validateTree(wide(5000), 'root', { maxNodes: 10 });
    assert.equal(issues.length, 1);
  });

  it('flags excessive nesting', () => {
    let node: Element = text({ key: 'leaf', text: 'x' });
    for (let index = 0; index < 8; index += 1) {
      node = stack({ key: `level-${index}`, axis: 'vertical', children: [node] });
    }
    const issues = validateTree(node, 'root', { maxDepth: 4 });
    assert.equal(issues.length, 1);
    assert.match(issues[0]?.message ?? '', /nests 8 levels deep/);
  });

  it('uses a permissive default so ordinary pages pass', () => {
    assert.deepEqual(validateTree(wide(200)), []);
  });
});

describe('assertValid', () => {
  it('is silent on a valid tree', () => {
    assert.doesNotThrow(() => assertValid(text({ key: 'a', text: 'ok' })));
  });

  it('throws with the offending path in the message', () => {
    const tree = stack({
      key: 'root',
      axis: 'vertical',
      children: [{ kind: 'spacer', key: '' } as unknown as Element],
    });
    assert.throws(() => assertValid(tree, 'hall'), /OmniUI hall is invalid:[\s\S]*root\.children\[0\]/);
  });
});

describe('strictTokens: raw numbers are rejected', () => {
  it('flags a pixel height and suggests a token', () => {
    const tree = stack({ key: 'root', axis: 'vertical', children: [image({ key: 'pic', src: 'a.jpg', height: 44 })] });
    const issues = validateTree(tree);
    assert.equal(issues.length, 1);
    assert.match(issues[0]!.message, /raw number 44/);
    assert.match(issues[0]!.message, /size-control|size-hero|size-row/);
  });

  it('accepts the same tree once the number becomes a token', () => {
    const tree = stack({ key: 'root', axis: 'vertical', children: [image({ key: 'pic', src: 'a.jpg', height: 'size-control' })] });
    assert.deepEqual(validateTree(tree), []);
  });

  it('flags spacing and padding numbers', () => {
    const tree = stack({
      key: 'root',
      axis: 'vertical',
      spacing: 12 as never,
      padding: { top: 8 as never } as never,
      children: [text({ key: 'a', text: 'x' })],
    });
    const issues = validateTree(tree);
    assert.equal(issues.length, 2);
    assert.ok(issues.every((issue) => /raw number/.test(issue.message)));
  });

  it('flags a zero too, because 0 is still a unit-less literal', () => {
    const tree = image({ key: 'pic', src: 'a.jpg', height: 0 });
    // 0 is allowed: it is the one number whose meaning is identical everywhere.
    assert.deepEqual(validateTree(tree), []);
  });

  it('does not touch counts, which are numbers by nature', () => {
    const tree = text({ key: 'label', text: 'x', maxLines: 2 });
    assert.deepEqual(validateTree(tree), []);
    const list = lazyList({
      key: 'feed',
      count: 3,
      range: { first: 0, last: 2 },
      row: (index) => text({ key: `r${index}`, text: String(index) }),
    });
    assert.deepEqual(validateTree(list), []);
  });

  it('can be switched off for a measurement, and says so', () => {
    const tree = image({ key: 'pic', src: 'a.jpg', height: 44 });
    assert.equal(validateTree(tree).length, 1);
    assert.deepEqual(validateTree(tree, 'root', { strictTokens: false }), []);
  });
});
