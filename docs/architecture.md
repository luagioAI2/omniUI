# Architecture

> The short version: **one TypeScript tree describes structure and intent; each
> platform paints it with its own native widgets.** There is no second layout
> engine, no CSS, and no per-platform UI code.

## The one rule

The logic layer never states a pixel. Not `x`, not `y`, not `width: 120`. It
states a *structure* (this is a row of three things), an *intent* (the middle one
grows, the gap is `space-12`) and a *name* (`bg-surface`, `radius-card`). Turning
those into device units is the renderer's job, and it is the only place that
knows the screen density, the safe-area insets, the system font scale or whether
the user picked dark mode.

Everything else in this document follows from that rule.

## Three layers

```
┌──────────────────────────────────────────────────────────────┐
│  Logic (TypeScript, no platform imports)                     │
│  pages · state · dispatch · what the user sees               │
└───────────────────────────┬──────────────────────────────────┘
                            │  Frame  (element tree + tokens)
┌───────────────────────────▼──────────────────────────────────┐
│  Protocol (this package, @omniui/core)                       │
│  element model · tokens · validation · page stack · ranges   │
└───────────────────────────┬──────────────────────────────────┘
                            │  Commit  (frame + effects + depth)
┌───────────────────────────▼──────────────────────────────────┐
│  Host renderer (one per platform)                            │
│  web (DOM) · android (View) · ios (UIKit) · harmony (ArkUI)   │
└──────────────────────────────────────────────────────────────┘
```

The middle layer is the whole product. A renderer implements exactly one method:

```ts
interface AppHost {
  commit(update: Commit): void;
}

interface Commit {
  frame: Frame;          // the element tree to paint
  effects: Effect[];     // clipboard, haptics, toast, open link
  page: string;          // which page is on top
  depth: number;         // stack depth, so the host can animate
  pageChanged: boolean;  // true when the top page changed
}
```

That is the entire native surface. It is five fields and one method — small
enough that a new platform is a weekend, not a quarter.

## One frame per interaction

There is no `setFrame(id, ...)`, no `updateProps`, no observable graph. A page's
`render()` returns a complete tree; the host diffs it against the previous one by
`key` and reuses nodes.

Why the coarse-grained protocol:

- **It is trivially testable.** `render()` is a pure function of page state, so a
  unit test asserts on a plain object — no DOM, no mocks, no render loop.
- **Diffing is the host's problem, and hosts are good at it.** The DOM has one,
  RecyclerView has one, UITableView has one. Re-implementing it in the logic
  layer would throw that away.
- **It survives being generated.** The codegen emits ordinary `render()` bodies;
  a fine-grained update protocol would need dependency tracking, which is exactly
  the machinery that makes declarative frameworks hard to debug.

The cost is that a frame is rebuilt on every interaction. Measured on the demo
mall: 99 elements, ~1 ms to build, ~1 ms to diff. Virtualisation keeps the node
count flat as the list grows, which is why `lazyList` exists (below).

## Layout intent, not a layout engine

Six fields describe every container:

| field | meaning | maps to |
| --- | --- | --- |
| `axis` | main axis | flex-direction / orientation / axis |
| `spacing` | gap | `gap` / divider / spacing |
| `mainAlignment` | distribution | justify-content / gravity |
| `crossAlignment` | the other axis | align-items / gravity |
| `grow` | take free space | `flex-grow: 1` / `layout_weight` |
| `shrink` | give up space | `flex-shrink` |

These six are the **intersection** of flexbox, `LinearLayout`, `UIStackView` and
ArkUI `Flex`. That is not a coincidence — it is why there is no fourth layout
engine to write, debug and keep in sync. The renderer translates them into the
platform's own layout system, so layout is as fast and as correct as the
platform's own layout system.

`padding` uses `leading` / `trailing` rather than left / right so RTL mirrors
without a code change.

## Tokens

A token is a name, never a number: `space-16`, `bg-surface`, `radius-card`,
`size-control`, `opacity-disabled`, `stroke-icon`. The framework ships a neutral
palette; an app brands it in one place:

```ts
export const tokens = defineTokens({
  color: { accent: { light: '#4C5BFF', dark: '#7C88FF' } },
  size: { 'size-banner': 148 },
});
```

Token resolution is a renderer concern, which is what makes one tree correct on a
2x phone and a 3x tablet. See [tokens.md](./tokens.md).

## Lists: the range protocol

A list of 50 000 rows must never build 50 000 elements. `lazyList` inverts
control: the host knows what is visible, so the host reports it.

```ts
lazyList({
  key: 'feed',
  rowCount: products.length,
  range: ctx.range('feed'),        // filled in by the runtime
  row: (index) => productRow(products[index]),
})
```

The renderer scrolls, computes the visible range, and dispatches
`{ kind: 'range', id: 'feed', range }`. The runtime stores it **before** calling
the page (a bug we shipped once and now have a regression test for), so
`ctx.range()` is correct on the next render. The page returns
`[first - overscan, last + overscan]`.

Row heights are estimated from a token and corrected by measurement; the visible
range is found by binary search over a monotonic offset function, so scrolling
costs `O(log n)` rather than `O(n)`. On the demo mall, a 12-row list and a
filtered 2-row list both keep **7 mounted rows**.

## Page stack and lifecycle

`App` owns the stack. `push` / `pop` / `reset`, plus `presentSheet` for modals.
Each entry keeps its page instance, so going back restores state — including
scroll offset, because the web renderer hides inactive pages with
`visibility: hidden` rather than `display: none`.

`onAppear` / `onDisappear` fire on transitions; `onBack` can veto a back gesture
(return `false` to show a confirm dialog instead).

The context is passed in, never imported as a singleton:

```ts
render(ctx: PageContext): RenderResult
dispatch(event: OmniEvent, ctx: PageContext): void
```

Which means a page is testable in isolation and two apps can live in one process.

## Validation and budgets

`validateTree` runs on every frame in development. It catches the mistakes that
are otherwise invisible:

- a typo'd `kind` (renders nothing, no error)
- duplicate sibling `key`s (diffing reuses the wrong node, so scroll and focus jump)
- a missing required prop
- an enum value outside the allowed set
- a tree over the node budget (default 4000) or nesting limit (default 60)

The budget matters because a frame is rebuilt per interaction: an accidentally
unvirtualised list of 10 000 rows is not a slow render, it is a frozen app.
Validation stops walking once it is over budget, so reporting stays cheap.

## What is deliberately not here

Honest list, because a framework's gaps matter as much as its features:

- **No animation API yet.** Transitions are the host's job today (the web
  renderer animates page push). A frame-level `transition` field is the next
  protocol addition.
- **No native renderers yet.** Android / iOS / HarmonyOS are M3+. The Web
  renderer is the reference implementation, and
  [writing-a-renderer.md](./writing-a-renderer.md) is the spec for the others.
- **No dynamic `import()` in bundles.** The bundler is deliberately small; code
  splitting is not implemented.
- **No CSS, and no escape hatch to CSS.** `native` embeds a host-provided view by
  name; it does not let you write styles.
- **No type-checking during bundling.** The bundler transpiles per file
  (`ts.transpileModule`), so it does not catch type errors — run `tsc` for that.
  `npm run build` does both.

## Where the design came from

This architecture was not invented in the abstract. It was reverse-engineered
from a shipping product's Android APK — QuickJS host, one generic JNI surface,
layout on the native side, zero coordinate literals in 73 pages of generated
code.

The full analysis (class names, bundle structure, JNI surface, replayable
commands) is kept out of this repository: it names a specific product and
version, and publishing it would be a different kind of document than a design
rationale. What it established is reflected in the two conclusions below, each
of which you can check against the code here.

Two conclusions from that analysis shaped this codebase:

1. **The A/B question is settled in favour of a platform-neutral tree plus a
   runtime renderer**, not generated native source. Generated native source
   loses hot update and multiplies the work by the number of platforms.
2. **Layout belongs to the platform.** An earlier draft of this project put a
   Yoga-style layout engine in TypeScript. That was the wrong direction: it
   duplicates work every platform already does better, and it is where the
   pixel-shaped bugs came from.

## Reading order

1. [element-reference.md](./element-reference.md) — the 16 kinds and their props
2. [tokens.md](./tokens.md) — how naming replaces numbers
3. [writing-a-renderer.md](./writing-a-renderer.md) — implement a new platform
4. [`examples/mall`](../examples/mall) — a complete app, zero pixel literals
