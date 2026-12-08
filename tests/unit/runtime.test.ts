import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { App, stack, text, type Commit, type Page, type PageContext, type RenderResult } from '@omniui/core';

/** Records every commit so assertions can look at the real frame. */
class RecordingHost {
  commits: Commit[] = [];
  commit(update: Commit): void {
    this.commits.push(update);
  }
  get last(): Commit {
    const commit = this.commits[this.commits.length - 1];
    if (!commit) throw new Error('no commit recorded');
    return commit;
  }
  /** Text of the frame's first text node — the cheapest way to see state. */
  get label(): string {
    const find = (node: unknown): string | undefined => {
      if (!node || typeof node !== 'object') return undefined;
      const record = node as Record<string, unknown>;
      if (record['kind'] === 'text') return String(record['text']);
      for (const child of (record['children'] as unknown[]) ?? []) {
        const found = find(child);
        if (found !== undefined) return found;
      }
      return undefined;
    };
    return find(this.last.frame.root) ?? '';
  }
}

/** Minimal page: renders one text node holding a field, counts appearances. */
class CounterPage implements Page {
  renders = 0;
  appears = 0;
  disappears = 0;
  value = 0;
  lastRange: string = 'none';

  render(ctx: PageContext): RenderResult {
    this.renders += 1;
    const range = ctx.range('feed');
    if (range) this.lastRange = `${range.first}-${range.last}`;
    return stack({
      key: 'root',
      axis: 'vertical',
      children: [text({ key: 'label', text: `${this.value}:${this.lastRange}` })],
    });
  }

  dispatch(event: { kind: string; id?: string }, ctx: PageContext): void {
    if (event.kind === 'action' && event.id === 'inc') this.value += 1;
    if (event.kind === 'action' && event.id === 'next') ctx.push('second');
    if (event.kind === 'action' && event.id === 'timer-start') ctx.startTimer('tick', 5);
    if (event.kind === 'action' && event.id === 'effect') ctx.effect({ kind: 'haptic', style: 'light' });
    if (event.kind === 'timer') this.value += 100;
  }

  onAppear(): void {
    this.appears += 1;
  }

  onDisappear(): void {
    this.disappears += 1;
  }
}

const makeApp = (): { app: App; host: RecordingHost; page: CounterPage } => {
  const page = new CounterPage();
  const app = new App({ pages: { first: () => page, second: () => new CounterPage() } });
  const host = new RecordingHost();
  app.mount(host, 'first');
  return { app, host, page };
};

describe('App page stack', () => {
  it('commits the first frame on mount', () => {
    const { host } = makeApp();
    assert.equal(host.commits.length, 1);
    assert.equal(host.last.page, 'first');
    assert.equal(host.last.depth, 1);
    assert.equal(host.last.pageChanged, true);
  });

  it('pushes, then pops back to the same page instance', () => {
    const { app, host, page } = makeApp();
    app.push('second');

    assert.equal(app.depth, 2);
    assert.equal(app.page, 'second');
    assert.equal(host.last.pageChanged, true);
    // Leaving the first page must tell it so, or its timers keep running.
    assert.equal(page.disappears, 1);

    assert.equal(app.pop(), true);
    assert.equal(app.page, 'first');
    // The same instance is back: state and scroll offset survive.
    assert.equal(page.appears, 2);
    assert.equal(host.last.page, 'first');
  });

  it('refuses to pop the root page and reports why', () => {
    const { app, host } = makeApp();
    // `pop()` is the low-level call; the "cannot go back" notice belongs to the
    // back event, which is what a host actually sends.
    assert.equal(app.pop(), false);
    assert.equal(app.depth, 1);

    app.dispatch({ kind: 'back' });
    assert.equal(app.depth, 1);
    assert.equal(host.last.effects.length, 1);
    assert.match(JSON.stringify(host.last.effects[0]), /back ignored: root page/);
  });

  it('resets the stack to a single page', () => {
    const { app } = makeApp();
    app.push('second');
    app.reset('first');
    assert.equal(app.depth, 1);
    assert.equal(app.page, 'first');
  });

  it('throws a readable error for an unregistered page', () => {
    const { app } = makeApp();
    assert.throws(() => app.push('nope'), /unknown page "nope".*Registered: first, second/);
  });
});

describe('App dispatch', () => {
  it('re-renders after a page handles an action', () => {
    const { app, host, page } = makeApp();
    const before = host.commits.length;
    app.dispatch({ kind: 'action', id: 'inc' });
    assert.equal(page.value, 1);
    assert.equal(host.commits.length, before + 1);
    assert.equal(host.label, '1:none');
  });

  /**
   * Regression test. The host reports a visible range; the runtime has to
   * remember it *before* calling the page, because `ctx.range(key)` is what
   * decides which rows exist. Without this the list renders zero rows and
   * virtualisation silently does nothing.
   */
  it('remembers a reported range so ctx.range answers on the next render', () => {
    const { app, host } = makeApp();
    app.dispatch({ kind: 'range', id: 'feed', range: { first: 4, last: 9 }, count: 100 });
    assert.equal(host.label, '0:4-9');
  });

  it('does not re-render when the host reports the same range twice', () => {
    const { app, host } = makeApp();
    app.setRange('feed', { first: 0, last: 5 });
    const after = host.commits.length;
    app.setRange('feed', { first: 0, last: 5 });
    assert.equal(host.commits.length, after);
  });

  it('keeps a range separate per list key', () => {
    const { app, host } = makeApp();
    app.setRange('feed', { first: 1, last: 2 });
    app.setRange('other', { first: 7, last: 8 });
    // `feed` is the one the page reads, so a later list must not overwrite it.
    assert.equal(host.label, '0:1-2');
  });

  it('lets a page push from inside dispatch', () => {
    const { app } = makeApp();
    app.dispatch({ kind: 'action', id: 'next' });
    assert.equal(app.page, 'second');
  });
});

describe('App effects and timers', () => {
  it('carries queued effects into the next commit and clears them', () => {
    const { app, host } = makeApp();
    app.dispatch({ kind: 'action', id: 'effect' });
    assert.deepEqual(host.last.effects, [{ kind: 'haptic', style: 'light' }]);
    app.dispatch({ kind: 'action', id: 'inc' });
    assert.deepEqual(host.last.effects, []);
  });

  it('fires a one-shot timer once', async () => {
    const { app, page } = makeApp();
    app.dispatch({ kind: 'action', id: 'timer-start' });
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(page.value, 100);
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(page.value, 100);
  });

  it('cancels a timer when the app unmounts', async () => {
    const { app, page } = makeApp();
    app.dispatch({ kind: 'action', id: 'timer-start' });
    app.unmount();
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(page.value, 0);
  });
});

describe('App host state', () => {
  it('re-renders on viewport change and exposes the size to pages', () => {
    const { app, host } = makeApp();
    const before = host.commits.length;
    app.setViewport(390, 844);
    assert.equal(host.commits.length, before + 1);
    assert.deepEqual(app.context.viewport(), { width: 390, height: 844 });
  });

  it('ignores a redundant viewport change', () => {
    const { app, host } = makeApp();
    app.setViewport(390, 844);
    const before = host.commits.length;
    app.setViewport(390, 844);
    assert.equal(host.commits.length, before);
  });

  it('turns a scheme change into a traitsChanged event', () => {
    const { app, host } = makeApp();
    app.setScheme('dark');
    assert.equal(app.context.scheme(), 'dark');
    assert.equal(host.commits.length, 2);
  });

  /**
   * Two layers, two contracts. A frame carries `{key,args}` untouched so the
   * host can translate at paint time; a page that needs the string in its own
   * logic calls `ctx.t`. Both go through the same translator.
   */
  it('leaves localisation keys in the frame for the host to resolve', () => {
    const page: Page = {
      render: () => text({ key: 'label', text: { key: 'hello', args: ['world'] } }),
    };
    const app = new App({ pages: { p: () => page }, translate: (key, args) => `${key}(${args?.join(',')})` });
    const host = new RecordingHost();
    app.mount(host, 'p');

    const root = host.last.frame.root as { text?: unknown };
    assert.deepEqual(root.text, { key: 'hello', args: ['world'] });
  });

  it('resolves a key through ctx.t for logic that needs a string', () => {
    let resolved = '';
    const page: Page = {
      render: (ctx) => {
        resolved = ctx.t({ key: 'hello', args: ['world'] });
        return text({ key: 'label', text: resolved });
      },
    };
    const app = new App({ pages: { p: () => page }, translate: (key, args) => `${key}(${args?.join(',')})` });
    const host = new RecordingHost();
    app.mount(host, 'p');

    assert.equal(resolved, 'hello(world)');
    assert.equal(host.label, 'hello(world)');
  });
});
