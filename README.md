<div align="center">

# OmniUI

**One TypeScript tree. Native widgets on every platform.**

No declarative UI. No CSS. No per-platform screen code.

[中文](./README.zh-CN.md) · [Architecture](./docs/architecture.md) · [Element reference](./docs/element-reference.md) · [Writing a renderer](./docs/writing-a-renderer.md)

</div>

---

<table>
  <tr>
    <td align="center"><img src="./docs/screenshot-login.png" width="240" alt="Login" /><br /><sub>Login</sub></td>
    <td align="center"><img src="./docs/screenshot-hall.png" width="240" alt="Hall" /><br /><sub>Hall · virtualised feed</sub></td>
    <td align="center"><img src="./docs/screenshot-create.png" width="240" alt="Create" /><br /><sub>Create · empty state</sub></td>
  </tr>
</table>

<p align="center"><sub>The <a href="./examples/mall">demo mall</a> — one set of TypeScript, <strong>zero pixel literals</strong>.</sub></p>

## The problem

You have an app that must run on Android, iOS, HarmonyOS and the Web. Every
cross-platform UI toolkit makes you choose:

- **Declarative + virtual DOM** (React Native, Flutter): one language, but a
  second rendering engine to keep in sync with each platform, and a debugging
  experience that is a stack trace through a bridge.
- **Generate native source** (Kotlin / Swift / ArkTS): fast and native, but
  changing one line means a new release, and the work multiplies by the number of
  platforms.
- **Web in a WebView**: consistent, and consistently not native.

OmniUI takes a fourth path. **The logic layer emits a semantic tree of names and
intent. Each platform paints it with its own widgets.** Layout, animation,
density, safe areas and dark mode stay on the native side, where they are already
correct.

## What a page looks like

```ts
import {
  button,
  card,
  stack,
  text,
  textField,
  type OmniEvent,
  type Page,
  type PageContext,
  type RenderResult,
} from '@omniui/core';

export class LoginPage implements Page {
  private error = '';

  render(): RenderResult {
    return stack({
      key: 'page',
      axis: 'vertical',
      background: 'bg-page',
      padding: { top: 'space-24', leading: 'space-20', bottom: 'space-24', trailing: 'space-20' },
      spacing: 'space-16',
      children: [
        text({ key: 'brand', text: 'Aurora Store', textStyle: 'title' }),
        card({
          key: 'form',
          axis: 'vertical',
          spacing: 'space-12',
          shadow: 'shadow-card',
          children: [
            textField({ key: 'phone', value: '', placeholder: 'Phone', changeAction: 'phone' }),
            button({ key: 'submit', label: 'Sign in', role: 'primary', action: 'submit' }),
            ...(this.error ? [text({ key: 'error', text: this.error, color: 'destructive' })] : []),
          ],
        }),
      ],
    });
  }

  dispatch(event: OmniEvent, ctx: PageContext): void {
    if (event.kind === 'action' && event.id === 'submit') ctx.push('hall');
  }
}
```

Notice what is **not** there: no `x`, no `y`, no `width: 320`, no style sheet, no
`useState`, no dependency array. `space-20` and `bg-page` are names the platform
resolves; `role: 'primary'` is what makes the button look like a button on that
platform.

## How it works

```
        your TypeScript                        the platform
┌─────────────────────────────┐        ┌──────────────────────────────┐
│  pages · state · dispatch   │        │  Android   (Views)           │
│  render() -> element tree   │        │  iOS       (UIKit)           │
└──────────────┬──────────────┘        │  HarmonyOS (ArkUI)           │
               │  Frame                │  Web       (DOM)             │
┌──────────────▼──────────────┐        └──────────────▲───────────────┘
│  @omniui/core               │                       │
│  element model · tokens     │      Commit           │
│  page stack · ranges        │───────────────────────┘
└─────────────────────────────┘   (frame + effects + depth)
```

The native surface is **one method**:

```ts
interface AppHost {
  commit(update: Commit): void;
}
```

Five fields, one method. That is what a new platform has to implement — which is
why "add HarmonyOS" is a weekend rather than a quarter. See
[writing-a-renderer.md](./docs/writing-a-renderer.md).

Two renderers implement it today, and they share the same bundle:

| | Web | Android |
| --- | --- | --- |
| Contract | `AppHost` in the DOM | `AppHost` across QuickJS + JNI |
| Layout | flexbox | `LinearLayout` / `FrameLayout` |
| Text | DOM text nodes | `TextView` (font scale, IME, TalkBack) |
| Icons | inline SVG | `Path` from the same SVG strings |
| Bundle | `app.js` 121.8 KB | `android.js` 73.2 KB |
| Verified | 70 unit + 13-step browser e2e | 20 JNI checks + 13 no-DOM checks |

Splitting the app entry is what makes the sharing real: `boot.ts` holds the pages
and the theme, `app.ts` binds it to the DOM, `android.ts` binds the same modules to
QuickJS. See [android-renderer.md](./docs/android-renderer.md).

## Design rules

These are non-negotiable, and they are what keep the output looking native:

1. **The logic layer never states a pixel.** Structure and intent only.
2. **Tokens, not values.** `space-16`, `bg-surface`, `radius-card`, `size-control`.
3. **The six layout fields are the intersection of the four platforms' layout
   systems.** No fourth layout engine to write or debug.
4. **One frame per interaction.** `render()` returns a whole tree; the host diffs
   it by `key`. No fine-grained update protocol, no dependency tracking.
5. **`role` carries the appearance.** `primary`, `destructive`, `plain` — so a
   button is a native button, not a styled `div`.
6. **Lists report their visible range.** A 50 000-row list mounts 7 rows.
7. **No CSS and no escape hatch to CSS.** `native` embeds a host view by name; it
   does not let you smuggle styles.

## Quick start

Not on npm yet — this is a workspace you clone.

```bash
git clone <this-repo> omniui
cd omniui
npm install

npm run build     # typecheck, bundle the demo, regenerate docs
npm run serve     # http://127.0.0.1:4391/examples/mall/index.html
```

Node 20+, and nothing else. The bundler is built on `typescript` alone — there is
no native binary in the dependency tree, so `npm i` works on Windows and on CI.

### Your own app

```
my-app/
├── omniui.config.json
├── index.html
└── src/
    ├── app.ts       # createWebApp({ container, pages, initial })
    ├── theme.ts     # defineTokens({ ... })  — your brand, not the framework's
    └── pages/
        └── home.ts
```

```json
{ "entry": "src/app.ts", "theme": "src/theme.ts", "global": "MyApp" }
```

```bash
npm run build:check
node build/packages/codegen/src/cli.js my-app
```

That emits three files next to your app: `app.js` (the bundle), `tokens.json` and
`schema.json` (what a native renderer reads).

## Status

Honest, because a framework's gaps matter as much as its features.

| | |
| --- | --- |
| **Working** | Web renderer (DOM), element model, tokens, page stack, virtualised lists, validation, bundler, codegen CLI, 70 unit tests, 13-step browser e2e |
| **Structurally complete, visually unproven** | Android renderer: 16 kinds → Kotlin views, QuickJS host, JNI boundary verified end to end — but no device or emulator run yet |
| **Not yet** | iOS / HarmonyOS renderers, animation API, code splitting, npm publication |
| **Deliberately out** | CSS, declarative UI, a JS layout engine, per-platform screen code |

The Android side deserves a precise caveat rather than a checkmark. What is proven:
52 Kotlin classes compile clean, the C bridge links and exports exactly five JNI
symbols, the bundle runs with no DOM present, and 20 checks drive login → hall →
create across the real `.so` on a JVM. What is *not* proven: a single pixel has
never been drawn on a device. `docs/android-renderer.md` spells out both lists and
one open upstream bug.

The demo mall is real: a login form, a virtualised hall with category filtering, a
generation flow with a spinner and points deduction. It runs through the same
code path a native renderer will.

## Repository layout

```
packages/
  core/       element model, tokens, runtime, page stack, validation, schema
  web/        DOM renderer — the reference implementation
  android/    QuickJS host + Kotlin view renderer
  codegen/    zero-dependency bundler + `omniui` CLI
examples/
  mall/       complete demo app, no pixel literals
tests/
  unit/       App, TokenResolver, VirtualList, validateTree, bundler
  e2e/        drives a real Chrome over DevTools Protocol
docs/         architecture, element reference, tokens, renderer specs
scripts/      doc generator, icon emitter, static server, headless harnesses
```

## Documentation

- [Architecture](./docs/architecture.md) — the three layers and why
- [Element reference](./docs/element-reference.md) — all 16 kinds, generated from the schema
- [Design tokens](./docs/tokens.md) — naming instead of numbers
- [Writing a renderer](./docs/writing-a-renderer.md) — implement a new platform
- [Android renderer](./docs/android-renderer.md) — what is verified, what is not, and why

## Keeping the platforms in sync

The problem this project was built to solve, stated plainly: a small UI change
should not mean editing the same thing once per platform, and it should not leave
the platforms subtly different afterwards.

Four layers, and they are all checks rather than conventions:

| Layer | What it does | Command |
| --- | --- | --- |
| **Raw numbers are rejected** | `height: 44` fails the build; the message names a token to use instead | `npm run check:frames` |
| **Semantic components** | `pageHeader`, `listRow`, `field`, `pill`, `chipGroup` — one implementation, every page | — |
| **Cross-platform snapshots** | Both renderers resolve every node; any divergence prints the node path and both values | `npm run check:consistency` |
| **Written rules** | [modifying-a-page.md](./docs/modifying-a-page.md) — the order to make a change in | — |

```bash
npm run check          # all four, in dependency order
```

The snapshot check is the interesting one. It does **not** compare pixels — flexbox
and `LinearLayout` may legitimately differ by a subpixel. It compares what each
platform *understood*: node kinds, resolved token values, layout fields, keys.
That is the only definition of "equivalent" that survives two layout engines.

It found three real divergences while being built: the Android renderer dropped
alpha when reporting colours, its icon size was not resolved, and neither end
agreed on the default foreground. All three were invisible on the Web side.

## Verifying it yourself

```bash
npm test              # 104 unit tests, including 9 drift regression cases
npm run check         # frames, cross-platform snapshots, no-DOM, Android contract
npm run test:e2e      # a real browser, driven over CDP
```

Each one prints numbers, not just "pass". The e2e probe reports how many rows were
built, where the scroll offset landed, and how many nodes the tree has — so a
regression shows up as a changed number rather than a changed colour.

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). The short version: `npm test` must pass,
docs are generated (`npm run docs`) rather than hand-edited, and a new element kind
needs a renderer implementation on every supported platform plus a schema entry.

## License

MIT. See [LICENSE](./LICENSE).
