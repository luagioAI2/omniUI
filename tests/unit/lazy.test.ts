import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { VirtualList } from '@omniui/web/lazy';

interface FakeStyle {
  [key: string]: string;
}

interface FakeRow {
  dataset: Record<string, string | undefined>;
  style: FakeStyle;
}

/**
 * The list only reads three things off its elements, so plain objects are
 * enough. Keeping the fake this small is the point: if the geometry ever
 * starts depending on real layout, these tests break and that is worth knowing.
 */
const makeList = (): {
  list: VirtualList;
  scroller: { scrollTop: number; clientHeight: number };
  spacer: { style: FakeStyle };
  layer: { children: FakeRow[] };
} => {
  const scroller = { scrollTop: 0, clientHeight: 300 };
  const spacer = { style: {} as FakeStyle };
  const layer = { children: [] as FakeRow[] };
  const list = new VirtualList(
    scroller as unknown as HTMLElement,
    spacer as unknown as HTMLElement,
    layer as unknown as HTMLElement,
  );
  return { list, scroller, spacer, layer };
};

describe('VirtualList geometry', () => {
  it('computes total height from estimate, spacing and count', () => {
    const { list } = makeList();
    list.setGeometry(10, 100, 10);
    // 10 rows of 100 plus 9 gaps of 10.
    assert.equal(list.totalHeight(), 1090);
  });

  it('is empty at count 0', () => {
    const { list } = makeList();
    list.setGeometry(0, 100, 10);
    assert.equal(list.totalHeight(), 0);
    assert.deepEqual(list.visibleRange(), { first: 0, last: 0 });
  });

  it('falls back to a sane estimate when given 0', () => {
    const { list } = makeList();
    list.setGeometry(2, 0, 0);
    assert.equal(list.totalHeight(), 88);
  });

  it('applies measured deltas to every following offset', () => {
    const { list } = makeList();
    list.setGeometry(10, 100, 0);
    list.measure(0, 150);

    assert.equal(list.offsetOf(0), 0);
    assert.equal(list.offsetOf(1), 150);
    assert.equal(list.offsetOf(2), 250);
    assert.equal(list.totalHeight(), 1050);
  });

  it('ignores a measurement that matches the estimate', () => {
    const { list } = makeList();
    list.setGeometry(10, 100, 0);
    list.measure(0, 100);
    assert.equal(list.totalHeight(), 1000);
  });

  it('ignores non-positive measurements so a hidden row cannot poison geometry', () => {
    const { list } = makeList();
    list.setGeometry(10, 100, 0);
    list.measure(0, 0);
    list.measure(1, -20);
    assert.equal(list.totalHeight(), 1000);
  });

  it('clamps out-of-range indices instead of returning garbage', () => {
    const { list } = makeList();
    list.setGeometry(5, 100, 0);
    assert.equal(list.offsetOf(-3), 0);
    assert.equal(list.offsetOf(99), 500);
  });
});

describe('VirtualList visible range', () => {
  it('reports the rows covering the viewport at the top', () => {
    const { list } = makeList();
    list.setGeometry(100, 100, 0);
    assert.deepEqual(list.visibleRange(), { first: 0, last: 3 });
  });

  it('follows the scroll offset', () => {
    const { list, scroller } = makeList();
    list.setGeometry(100, 100, 0);
    scroller.scrollTop = 250;
    assert.deepEqual(list.visibleRange(), { first: 2, last: 5 });
  });

  it('never reports past the last row', () => {
    const { list, scroller } = makeList();
    list.setGeometry(6, 100, 0);
    scroller.scrollTop = 400;
    assert.deepEqual(list.visibleRange(), { first: 4, last: 5 });
  });

  it('respects measured heights when locating the range', () => {
    const { list, scroller } = makeList();
    list.setGeometry(100, 100, 0);
    // Row 0 is really 400 tall, so rows shift down by 300. At scrollTop 300 the
    // viewport spans 300..600: the tail of row 0, rows 1 and 2, and row 3
    // exactly at the bottom edge.
    list.measure(0, 400);
    scroller.scrollTop = 300;
    assert.deepEqual(list.visibleRange(), { first: 0, last: 3 });
  });

  it('reports a change once, then stays quiet', () => {
    const { list } = makeList();
    list.setGeometry(100, 100, 0);
    assert.equal(list.updateRange(), true);
    assert.equal(list.updateRange(), false);
  });

  it('reports a change after scrolling', () => {
    const { list, scroller } = makeList();
    list.setGeometry(100, 100, 0);
    list.updateRange();
    scroller.scrollTop = 500;
    assert.equal(list.updateRange(), true);
    assert.deepEqual(list.range, { first: 5, last: 8 });
  });
});

describe('VirtualList layout', () => {
  it('sizes the spacer and positions each row absolutely', () => {
    const { list, spacer, layer } = makeList();
    list.setGeometry(4, 100, 10);
    layer.children.push(
      { dataset: { index: '0' }, style: {} },
      { dataset: { index: '2' }, style: {} },
    );

    list.layout();

    assert.equal(spacer.style['height'], '430px');
    assert.equal(layer.children[0]?.style['top'], '0px');
    assert.equal(layer.children[0]?.style['position'], 'absolute');
    // Row 2 sits after two strides of 110.
    assert.equal(layer.children[1]?.style['top'], '220px');
  });

  it('skips children that are not rows', () => {
    const { list, layer } = makeList();
    list.setGeometry(4, 100, 0);
    layer.children.push({ dataset: {}, style: {} });
    assert.doesNotThrow(() => list.layout());
    assert.equal(layer.children[0]?.style['top'], undefined);
  });

  it('scrolls to an index by its offset', () => {
    const { list, scroller } = makeList();
    list.setGeometry(10, 100, 0);
    list.measure(0, 150);
    list.scrollToIndex(2);
    assert.equal(scroller.scrollTop, 250);
  });
});
