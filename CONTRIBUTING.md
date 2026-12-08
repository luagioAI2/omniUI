# Contributing

Thanks for taking the time. This project has strong opinions, and they are
documented — reading them first will save you a rewrite.

**Read [docs/architecture.md](./docs/architecture.md) before your first change.**
The seven design rules in the README are not style preferences; a patch that
breaks one will be declined regardless of how well it works.

## Setup

```bash
npm install
npm run build     # typecheck + bundle the demo + regenerate docs
npm test          # 70 unit tests
npm run serve     # http://127.0.0.1:4391/examples/mall/index.html
```

Node 20 or newer. There are no other requirements — the bundler uses only
`typescript`, deliberately, so that `npm i` has no native binary to compile.

## The loop

```bash
npm test                     # must be green before you open a PR
npm run test:e2e             # browser probe; needs a Chrome (it can spawn one)
```

`npm test` runs `tsc` first, so a type error fails the tests. That is intentional:
`node --test` alone would happily run code that does not compile.

## What goes where

| you are adding | put it in |
| --- | --- |
| a new element kind | `packages/core/src/{element,schema,build}.ts` + a renderer implementation + tests |
| a design token | `packages/core/src/tokens.ts` — **only** if it is product-neutral |
| brand colours, product sizes | the app's `theme.ts`, never the framework |
| platform behaviour | that platform's renderer package |
| a doc page | `docs/`, or the generator if it can be derived |

**A token with a product word in it does not belong in the framework.** `space-16`
is a framework token; `price`, `banner`, `size-hero` are not. The framework must
not be owned by its first demo app.

## Adding an element kind

The bar is high on purpose: every kind is a capability that **every** renderer has
to implement, forever. If it can be built from `stack` + `text` + `button`, build
it that way instead.

If it genuinely needs a kind:

1. Add the interface to `element.ts` and the kind to the `ElementKind` union.
2. Add the entry to `ELEMENT_SCHEMA` in `schema.ts` — **with a `note` on every
   prop.** The notes become the generated docs and the only explanation a native
   renderer author gets.
3. Add a builder to `build.ts`.
4. Implement it in `packages/web/src/renderer.ts`.
5. Add unit tests for the builder/validation, and an e2e assertion that it paints.
6. Run `npm run docs` and commit the regenerated files.

If you cannot implement it on a platform you do not have access to, say so in the
PR — a documented gap is fine, a silent one is not.

## Documentation is generated

`docs/element-reference.md` and `docs/tokens.md` are produced by
`scripts/gen-docs.mjs` from `schema.ts` and `tokens.ts`. **Do not edit them by
hand** — change the source and run:

```bash
npm run docs
```

Hand-written docs are `architecture.md`, `writing-a-renderer.md` and
`quicktui-v2-architecture.md`.

## Tests

Two layers, and they test different things:

- **`tests/unit/`** — no DOM, no platform. `App` runs against a recording host and
  assertions are made on the frames it commits. This is where geometry, page-stack
  behaviour and validation belong.
- **`tests/e2e/`** — drives a real Chrome over the DevTools protocol. This is
  where "does it actually paint" belongs.

Two rules learned the hard way:

- **Assert numbers, not booleans.** `{ rows: 7, first: 1, last: 7, scrollTop: 426 }`
  tells you what broke; `ok: true` does not.
- **The e2e harness must disable the network cache.** A cached probe script
  silently tests the previous build and produces failures that are not real.

If you fix a bug, add the test that would have caught it. Several tests in
`tests/unit/` are named after bugs that shipped, and that is the point.

## Commits and PRs

- One logical change per commit; explain *why* in the message, not *what* (the
  diff says what).
- Run `npm test` before pushing.
- If you change behaviour, update the docs in the same PR.
- If you disagree with a design rule, open an issue with the trade-off spelled
  out. "It would be easier to write CSS" is a valid position — argue it, and it
  may change the rule.

## Reporting a bug

Include:

- the platform and version (and, for the Web renderer, the browser),
- the smallest page that reproduces it,
- what you expected and what happened,
- for layout bugs, a screenshot and the frame's element count if you have it.

## Code style

There is no linter config to fight. Match the surrounding file:

- comments explain **why**, never **what**;
- no `any` unless it is at a boundary with untyped data;
- prefer a named constant over a magic number, and a token over both;
- functions that fit on a screen.

## License

By contributing you agree your work is released under the [MIT License](./LICENSE).
