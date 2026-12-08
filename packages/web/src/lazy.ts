import type { VisibleRange } from '../../core/src/page.js';

/**
 * Virtual list geometry.
 *
 * Rows are absolutely positioned inside a spacer whose height is the estimated
 * total. `estimatedRowHeight` seeds the geometry; once a row is rendered its
 * real height is measured and stored as a delta, so a list of uniform rows
 * stays exact and a mixed list stays close.
 *
 * The visible range is found by binary search over a monotonic offset
 * function, so the cost is O(log n · measured) per scroll event instead of
 * O(n).
 */
export class VirtualList {
  private count = 0;
  private estimate = 44;
  private spacing = 0;
  /** measured height minus estimate, per row index */
  private deltas = new Map<number, number>();
  private lastRange: VisibleRange = { first: 0, last: 0 };

  constructor(
    private readonly scroller: HTMLElement,
    private readonly spacer: HTMLElement,
    private readonly layer: HTMLElement,
  ) {}

  setGeometry(count: number, estimate: number, spacing: number): void {
    this.count = count;
    this.estimate = estimate > 0 ? estimate : 44;
    this.spacing = spacing;
  }

  private get stride(): number {
    return this.estimate + this.spacing;
  }

  private prefixDelta(index: number): number {
    let sum = 0;
    for (const [row, delta] of this.deltas) {
      if (row < index) sum += delta;
    }
    return sum;
  }

  offsetOf(index: number): number {
    const clamped = Math.max(0, Math.min(index, this.count));
    return clamped * this.stride + this.prefixDelta(clamped);
  }

  totalHeight(): number {
    return Math.max(0, this.offsetOf(this.count) - this.spacing);
  }

  /** Record the measured height of a rendered row. */
  measure(index: number, height: number): void {
    if (height <= 0) return;
    const delta = height - this.estimate;
    if (Math.abs(delta) < 0.5) {
      this.deltas.delete(index);
      return;
    }
    if (this.deltas.get(index) === delta) return;
    this.deltas.set(index, delta);
  }

  /** Position every row element that carries `data-index`. */
  layout(): void {
    this.spacer.style.height = `${this.totalHeight()}px`;
    for (const child of Array.from(this.layer.children)) {
      const index = Number((child as HTMLElement).dataset['index']);
      if (Number.isNaN(index)) continue;
      const style = (child as HTMLElement).style;
      style.position = 'absolute';
      style.left = '0';
      style.right = '0';
      style.top = `${this.offsetOf(index)}px`;
    }
  }

  visibleRange(): VisibleRange {
    if (this.count === 0) return { first: 0, last: 0 };
    const top = this.scroller.scrollTop;
    const height = this.scroller.clientHeight || this.estimate;
    const first = this.indexAt(top);
    const last = Math.min(this.count - 1, this.indexAt(top + height));
    return { first, last: Math.max(first, last) };
  }

  /** Largest index whose offset is <= y. */
  private indexAt(y: number): number {
    let low = 0;
    let high = Math.max(0, this.count - 1);
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (this.offsetOf(mid) <= y) low = mid;
      else high = mid - 1;
    }
    return low;
  }

  /** Returns true when the range changed since the previous call. */
  updateRange(): boolean {
    const next = this.visibleRange();
    if (next.first === this.lastRange.first && next.last === this.lastRange.last) return false;
    this.lastRange = next;
    return true;
  }

  get range(): VisibleRange {
    return this.lastRange;
  }

  scrollToIndex(index: number): void {
    this.scroller.scrollTop = this.offsetOf(Math.max(0, index));
  }
}
