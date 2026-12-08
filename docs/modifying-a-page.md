# Modifying a page

Read this before changing UI. It is written for whoever does the editing — a
person or an AI — because the rules only work if they are followed the same way
every time.

## The one rule

**A page states structure and intent. It never states a pixel.**

Everything else here follows from that. Two platforms agree only if neither end
has to guess what a number meant.

```ts
// no
image({ key: 'thumb', src, width: 84, height: 84, radius: 12 })

// yes
image({ key: 'thumb', src, size: 'size-thumb', radius: 'radius-tile' })
```

`npm run check` fails the build on a raw number, so this is enforced rather than
suggested.

## The order to make a change in

1. **Look for the component first.** `field`, `pageHeader`, `listRow`, `pill`,
   `keyValueRow`, `chipGroup`, `section`. If what you need already exists, change
   the component — one edit, every page updates, both platforms stay aligned.

2. **If it does not exist, ask whether the change is one-off.** A single screen
   that needs something unique can compose elements directly. A pattern that
   appears twice belongs in `packages/core/src/components.ts`.

3. **If a token is missing, add it to the theme**, not to the page. Tokens live in
   `examples/<app>/src/theme.ts` (app branding) or `packages/core/src/tokens.ts`
   (framework neutral palette). A page-local number is never the answer.

4. **Run the checks.** `npm run check` runs, in order: token strictness, the
   cross-platform snapshot diff, the no-DOM run, and the Android host contract.
   All four must pass before the change is done.

## What each check catches

| Command | Catches |
| --- | --- |
| `npm run check:tokens` | raw numbers, unknown kinds, duplicate sibling keys |
| `npm run check:consistency` | Web and Android disagreeing about a resolved value |
| `npm run test:headless` | the app failing to boot or navigate without a browser |
| `npm run test:android` | the bundle violating the Android host contract |

`check:consistency` is the one that answers "is this still the same on every
end". It resolves both platforms' view of every node and diffs them; a
divergence prints the node path and both values.

## Recipes

### "Make the primary button taller"

Do not touch buttons in pages. In `packages/core/src/tokens.ts`, change
`size-control`, or add `size-control-lg` and point `button()` at it. Every button
on both platforms changes together.

### "This row needs a price on the right"

Use `listRow({ trailing: text({ key: 'price', text, textStyle: 'price-tag', color: 'price' }) })`.
`listRow` already puts the text column in a growing stack, so the trailing content
stays right-aligned without a spacer.

### "Add a screen"

1. Create `examples/<app>/src/pages/<name>.ts` implementing `Page`.
2. Register it in `boot.ts` (not `app.ts` — `app.ts` is the Web shell, and the
   Android bundle must see the page too).
3. Give the root a `screenEdges` value if it should extend under the system bars.
4. Run `npm run check`.

### "Change a colour"

Change the token in `theme.ts`. Never override it at the node. If a node needs a
different colour, that is a new token with a name describing its role
(`text-warning`, not `text-orange`).

## Things that look right and are wrong

- **`width: 0` / `height: 0`.** Zero is allowed by the checker because it means
  the same everywhere, but it is almost always a leftover. Delete the prop.
- **`grow: true` on every child.** Only the flexible one grows. Giving everything
  `grow` makes flexbox and LinearLayout distribute slack differently.
- **A `stack` used as a spacer.** Use `spacer({ grow: true })`.
- **`spacing` on one side only.** Sibling gaps belong to the parent; a child's
  own margin is not expressed anywhere, by design.
- **Text without `maxLines` in a row.** A long string will push a `listRow`'s
  trailing content off-screen. Rows truncate; give the text `maxLines`.

## When you cannot avoid a platform difference

You should not need to. If a real gap appears — a native control the semantic
model cannot express — the answer is a new element kind or a `native` node, added
to `schema.ts` and implemented in every renderer. Not a conditional in a page.

A page with `if (platform === 'android')` is the exact failure this framework
exists to remove.
