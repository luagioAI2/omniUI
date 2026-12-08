# Writing a renderer

A renderer paints frames with a platform's own widgets. This document is the
contract; [`packages/web/src`](../packages/web/src) is a working reference
implementation (~900 lines, no dependencies) and
[`packages/core/src/schema.ts`](../packages/core/src/schema.ts) is the
machine-readable version of everything below.

If you are implementing Android, iOS or HarmonyOS, read this once, then read
`renderer.ts` — it is written to be copied in shape.

## The whole contract

```ts
import { App, type Commit } from '@omniui/core';

const app = new App({ pages, tokens, translate });

// 1. Implement the host interface — one method.
const host = { commit: (update: Commit) => paint(update) };

// 2. Tell the app how big it is and which scheme the user prefers.
app.setViewport(width, height);
app.setScheme('dark');

// 3. Mount. This produces the first frame immediately.
app.mount(host, 'login');

// 4. Send input back in.
button.onClick = () => app.dispatch({ kind: 'action', id: 'submit' });
```

That is the entire integration. `App` owns the page stack, the timers, the
visible-range map and the effect queue; your renderer owns pixels.

### What `App` calls on you

| call | when | what to do |
| --- | --- | --- |
| `commit(update)` | every frame | diff `update.frame.root` against the previous tree and paint |

`Commit` carries `frame`, `effects`, `page`, `depth`, `pageChanged`. Use
`pageChanged` + `depth` to drive a push/pop transition; use `effects` to run
haptics, toasts, clipboard writes.

### What you call on `App`

| call | when |
| --- | --- |
| `mount(host, page)` | once, after the view exists |
| `setViewport(w, h)` | on rotation, resize, split-screen |
| `setScheme('light' \| 'dark')` | when the system appearance changes |
| `dispatch(event)` | on any user input |
| `unmount()` | when the view goes away (stops timers) |

`dispatch` takes one of: `action`, `change`, `submit`, `toggle`, `range`,
`scroll`, `back`, `timer`, `traitsChanged`, `service`. See
[`page.ts`](../packages/core/src/page.ts).

## Painting a frame

`frame.root` is a tree. Each node has a `kind` (16 of them — see
[element-reference.md](./element-reference.md)) and a `key` that is unique among
its siblings.

### 1. Diff by key, never rebuild

Rebuilding the whole view tree every frame throws away scroll offset, focus,
selection and in-flight animations. Keep a map `key -> native view` per parent and
reuse:

```kotlin
fun reconcile(parent: ViewGroup, node: Element, existing: MutableMap<String, View>) {
    val view = existing[node.key] ?: create(node).also { existing[node.key] = it }
    applyProps(view, node)
    if (node is Container) {
        val keep = node.children.map { it.key }.toSet()
        existing.keys.filter { it !in keep }.forEach { existing.remove(it)?.let(parent::removeView) }
        node.children.forEachIndexed { i, child ->
            val childView = reconcileOne(view as ViewGroup, child, existing)
            if (childView.parent == null) (view as ViewGroup).addView(childView, i)
        }
    }
}
```

Two rules that matter more than they look:

- **Order children by index**, not by arrival, or a reordered list flickers.
- **Hide, don't remove, an inactive page.** `display: none` (or removing the
  view) discards a scroll container's offset; `visibility: hidden` /
  `View.INVISIBLE` keeps it. This is a bug we shipped and fixed — going back from
  a detail page used to jump to the top of the list.

### 2. Resolve tokens, never trust the logic layer with units

```ts
const resolver = new TokenResolver(tokens);
resolver.color('bg-surface', 'dark');   // '#1C1C1E'
resolver.length('space-16');            // 16  (logical units)
resolver.font('headline');              // { size, weight, lineHeight }
resolver.opacity('opacity-disabled');   // 0.4
```

`resolver.length` returns **logical units**. Multiply by density on Android
(`dp`), use points on iOS, and CSS pixels on the Web. Never do the reverse —
never divide a measured pixel count by density and put it back into a token.

An unknown token returns `undefined` and records a warning. In development, log
those warnings once; they are how `bg-surfce` gets caught.

### 3. Resolve text

A text value is either a string or `{ key, args }`:

```ts
const text = typeof node.text === 'string' ? node.text : translate(node.text.key, node.text.args);
```

The frame carries the key unresolved on purpose: the host resolves at paint time,
so switching language does not need a re-render of the logic layer.

### 4. Map layout intent

The six container fields are the intersection of the four platforms' own layout
systems. Map them; do not implement a layout engine.

| element | Android (`LinearLayout`) | iOS (`UIStackView`) | Web |
| --- | --- | --- | --- |
| `axis: vertical` | `orientation = VERTICAL` | `axis = .vertical` | `flex-direction: column` |
| `spacing` | margins / `DividerItemDecoration` | `spacing` | `gap` |
| `mainAlignment: start\|center\|end\|between` | `gravity` | `alignment` + `distribution` | `justify-content` |
| `crossAlignment: start\|center\|end\|stretch` | `gravity` | `alignment` | `align-items` |
| `grow` | `layout_weight = 1` | `distribution = .fill` | `flex-grow: 1` |
| `shrink` | `layout_weight` + `minHeight = 0` | compression resistance | `flex-shrink: 1` |

`padding` uses `leading` / `trailing`; map those to `start` / `end` (Android
`setPaddingRelative`, iOS `leadingAnchor`/`trailingAnchor`,
`padding-inline-start`) so RTL mirrors for free.

`screenEdges: 'bottom'` means *add the bottom safe-area inset to this node's
padding*. It is how a tab bar stops sitting under the home indicator. Do not
hard-code a status-bar height anywhere — that is what `screenEdges` and
`topFill` are for.

### 5. Roles decide appearance

`button.role` is the reason a button looks native:

| role | Android | iOS | Web |
| --- | --- | --- | --- |
| `primary` | filled, accent, pill | filled, tint, corner radius | accent fill, pill |
| `secondary` | tonal | tinted | `accent-soft` |
| `standard` | outlined | bordered | `fill-secondary` |
| `plain` / `text` | text only | borderless | transparent |
| `destructive` | red text/fill | `.destructive` | `destructive` token |
| `cancel` / `reset` | dialog roles | `.cancel` / `.destructive` | tokens |

A renderer that ignores `role` and paints every button the same is the single
biggest reason a cross-platform UI looks foreign.

Also honour `hitSize`: the minimum touch target. On Android and iOS, raise it to
the platform minimum (48dp / 44pt) if the token is smaller.

## Lists: implement the range protocol

`lazyList` gives you `rowCount`, an estimated row height and a `row(index)`
function. **Never call `row()` for all indices.** The protocol:

1. Compute the visible range from your scroll offset and row heights.
2. Dispatch `{ kind: 'range', id: key, range: { first, last }, count: 0 }`.
3. The app re-renders and hands you `rows: [{ index, element }]` covering
   `[first - overscan, last + overscan]`.
4. Paint those rows only, positioned at their offsets.

Report a range only when it **changes**, and cap how many times one commit may
ask for more rows (the Web renderer uses 3). Without both guards you get an
infinite render loop — also a bug we shipped and fixed.

Row heights: estimate from `estimatedRowHeight`, then measure painted rows and
keep the delta per index. Uniform lists stay exact; mixed lists stay close. Find
the visible range by binary search over the offset function so scrolling is
`O(log n)`.

Reference: [`lazy.ts`](../packages/web/src/lazy.ts), 118 lines including
comments, and covered by unit tests in
[`tests/unit/lazy.test.ts`](../tests/unit/lazy.test.ts).

## Effects

`commit` hands you the effects queued since the last frame. Run them, then
discard; they are not replayed.

| effect | Android | iOS | Web |
| --- | --- | --- | --- |
| `haptic` | `HapticFeedbackConstants` | `UIImpactFeedbackGenerator` | `navigator.vibrate` (optional) |
| `toast` | `Snackbar` | custom overlay | in-app toast element |
| `clipboardWrite` | `ClipboardManager` | `UIPasteboard` | `navigator.clipboard` |
| `openLink` | `Intent.ACTION_VIEW` | `UIApplication.open` | `window.open` |
| `log` | `Log` | `os_log` | `console` |

Prefer an in-app toast over a system one: a system toast on Android 12+ is
restricted to two lines and ignores your styling.

## Accessibility

Every interactive node needs a label. Use `accessibilityLabel` when present,
otherwise the concatenated child text. Map `role` to the platform trait
(`Button`, `.button`, `Role.Button`) and expose `enabled` as the disabled state.
This is cheap to do at paint time and expensive to retrofit.

## A minimal renderer in ~200 lines

If you want the smallest thing that works, implement in this order:

1. `stack`, `text`, `spacer` — 80% of any layout.
2. `button` with `role` mapping — the thing users judge.
3. `scroll` and `lazyList` — lists are why people adopt a framework.
4. `image`, `divider`, `card` — cosmetic, trivial.
5. `textField`, `toggle` — the only two-way inputs.
6. `spinner`, `overlay`, `icon`, `richText`, `native` — as needed.

You can ship 1–3 and have a usable framework. `validateTree` will tell you
loudly when a page uses a kind you have not implemented yet.

## Testing a renderer

The Web renderer is verified by driving a real browser over the DevTools
protocol ([`tests/e2e`](../tests/e2e)) rather than `--dump-dom`, because a page
with a live timer never finishes "loading". Two lessons worth copying:

- **Disable the network cache in the harness.** A cached probe script silently
  tests the previous build. This produced more false failures than any real bug.
- **Assert numbers, not booleans.** "Rows 7, first 1, last 7, scrollTop 426" tells
  you what broke; "virtualisation works: true" does not.

The framework's own unit tests ([`tests/unit`](../tests/unit)) never touch a
platform: they run `App` against a recording host and assert on the frames. Do
the same for a native renderer — test the geometry and the diffing logic in a
plain unit test, and keep the platform-specific part thin.

## Checklist before you call it done

- [ ] Diffing reuses views by `key`; child order follows index
- [ ] Inactive pages are hidden, not destroyed
- [ ] No hard-coded status-bar or nav-bar heights
- [ ] Every colour, size and font comes from a token
- [ ] `role` changes the appearance of a button
- [ ] `hitSize` is at least the platform minimum
- [ ] Lazy lists report range changes once, and cap requests per commit
- [ ] Safe-area insets applied where `screenEdges` asks
- [ ] Dark mode switches without rebuilding the tree
- [ ] Text scales with the user's font-size setting
