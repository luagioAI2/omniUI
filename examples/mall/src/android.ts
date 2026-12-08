/**
 * Android host shim.
 *
 * The Android side runs this bundle inside QuickJS. Everything the platform has
 * to provide is collected in one object (`__omniNative`) and every call in the
 * other direction goes through four methods on `__omniHost`:
 *
 *   __omniNative.commit(json)      a new frame, serialised
 *   __omniNative.effect(json)      clipboard / link / haptic / toast / log
 *   __omniNative.tokens(json)      the resolved token table, sent once at boot
 *   __omniNative.log(level, text)  diagnostics
 *
 * and the platform pushes events back in via `__omniHost.dispatch(json)`,
 * `setViewport(w, h)`, `setScheme(name)` and `setRange(json)`.
 *
 * The frame is sent as data, not as an instruction list: no x/y, no resolved
 * pixels. Kotlin owns density, text scaling, safe areas and RTL, which is the
 * whole point of keeping layout native.
 */
import { TokenResolver, type Commit, type Effect, type OmniEvent } from '@omniui/core';
import { boot, pages, tokens } from './boot.js';

/** The platform installs this before evaluating the bundle. */
interface NativeBridge {
  commit(json: string): void;
  effect(json: string): void;
  tokens(json: string): void;
  log(level: string, message: string): void;
}

interface HostApi {
  dispatch(json: string): void;
  setViewport(width: number, height: number): void;
  setScheme(name: string): void;
  setRange(json: string): void;
}

declare const __omniNative: NativeBridge | undefined;

function bridge(): NativeBridge | undefined {
  return typeof __omniNative === 'undefined' ? undefined : __omniNative;
}

const resolveTokens = new TokenResolver(tokens);

/**
 * Resolve long/float font styles into numbers the platform can consume, but
 * leave colours as the light/dark pair — the platform picks per its own scheme
 * instead of us guessing.
 */
function tokenPayload(): string {
  const font: Record<string, unknown> = {};
  for (const name of Object.keys(tokens.font)) {
    font[name] = resolveTokens.font(name);
  }
  const payload = {
    color: tokens.color,
    font,
    space: tokens.space,
    size: tokens.size,
    radius: tokens.radius,
    stroke: tokens.stroke,
    opacity: tokens.opacity,
    shadow: tokens.shadow,
  };
  return JSON.stringify(payload);
}

const host = {
  commit(update: Commit): void {
    const native = bridge();
    if (!native) return;
    native.commit(
      JSON.stringify({
        frame: update.frame,
        page: update.page,
        depth: update.depth,
        pageChanged: update.pageChanged,
      }),
    );
    // Effects are one-shot: forwarded immediately, never stored in the frame.
    for (const effect of update.effects as Effect[]) {
      native.effect(JSON.stringify(effect));
    }
  },
};

const app = boot({ host, initial: 'login' });

const api: HostApi = {
  dispatch(json: string): void {
    app.dispatch(JSON.parse(json) as OmniEvent);
  },
  setViewport(width: number, height: number): void {
    app.setViewport(width, height);
  },
  setScheme(name: string): void {
    app.setScheme(name === 'dark' ? 'dark' : 'light');
  },
  setRange(json: string): void {
    const { id, range, count } = JSON.parse(json) as {
      id: string;
      range: { first: number; last: number };
      count: number;
    };
    app.dispatch({ kind: 'range', id, range, count });
  },
};

/*
 * Exposed so the Kotlin shell can reach in, as one object there is exactly one
 * thing to look up.
 *
 * A plain assignment rather than `Object.defineProperty`: with `writable: false`
 * the property is non-writable *and* non-enumerable, and a host that looks it up
 * by walking globals (or any runtime that snapshots them) will not see it. Plain
 * assignment is also what every other global in this bundle uses, so there is one
 * rule instead of two.
 */
/*
 * The shell calls through `invoke(name, argJson)`, one string in and one string
 * out, because the JNI boundary is deliberately string-only.
 *
 * A first attempt pointed the shell at `__omniHost.setViewport` directly and
 * passed "[390,844]" — which JS received as a single string argument against a
 * two-number signature, so the call silently did nothing and no frame was ever
 * committed. One adapter is cheaper than teaching JNI to marshal arrays.
 */
function invoke(payload: string): string {
  /*
   * One JSON argument, not two strings.
   *
   * The JNI boundary passes exactly one string per call, so the shell sends
   * `{"name":…,"arg":…}` and this unpacks it. An earlier version declared two
   * parameters and the shell's whole payload arrived as `name`, which produced
   * "unknown host command: {...}".
   */
  const { name, arg } = JSON.parse(payload) as { name: string; arg: string };
  const argJson = arg;
  switch (name) {
    case 'setViewport': {
      const [width, height] = JSON.parse(argJson) as [number, number];
      api.setViewport(width, height);
      return '';
    }
    case 'setScheme': {
      api.setScheme(JSON.parse(argJson) as string);
      return '';
    }
    case 'dispatch': {
      api.dispatch(argJson);
      return '';
    }
    case 'setRange': {
      api.setRange(argJson);
      return '';
    }
    default:
      throw new Error(`unknown host command: ${name}`);
  }
}

(globalThis as Record<string, unknown>)['__omniHost'] = { invoke, ...api };

/*
 * Also expose the adapter as a plain global function.
 *
 * The shell reaches into `__omniHost.invoke` by walking a dotted path, and on
 * Android that lookup returned nothing while a probe of the same object showed
 * `invoke=function`. Rather than debug the property walk on a device, the shell
 * calls a global function whose name has no dots — one less thing that can be
 * subtly wrong at the boundary.
 */
(globalThis as Record<string, unknown>)['__omniInvoke'] = invoke;

bridge()?.tokens(tokenPayload());
bridge()?.log('info', `omniui android host ready, ${Object.keys(pages).length} pages`);

export {};
