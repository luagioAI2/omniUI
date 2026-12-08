# Android renderer: current state

Written after building it, not before. It records what is verified, what is not,
and one upstream bug that is still open — because a framework whose docs overstate
its maturity is worse than one that ships less.

## What exists

```
packages/android/
  src/main/kotlin/dev/omniui/
    render/     ColorParser, TokenTable, Frame, LayoutMapper, IconSet, IconView, ViewRenderer
    quickjs/    QuickJs (the JNI wrapper)
    android/    OmniHost (bridge), OmniActivity (shell)
  src/main/cpp/
    omni_quickjs.c        five JNI entry points
    quickjs/              vendored QuickJS 2025-09-13 (MIT)
```

The bundle is built by the same codegen the Web renderer uses:

```bash
node packages/codegen/bin/omniui.mjs examples/mall \
  --config omniui.android.json --name android.js
# → examples/mall/android-assets/android.js   73.2 KB, 15 modules
```

`android.js` is smaller than the web `app.js` (121.8 KB) because the Web renderer
is not compiled into it. It bundles `@omniui/core` and the app's pages, and stops
at the host boundary.

## What is verified

| Check | Result | How |
|---|---|---|
| Kotlin compiles against `android.jar` | 52 classes, 0 errors, 0 warnings | `kotlinc -classpath android.jar` |
| C bridge compiles and links | 5 JNI symbols exported | `gcc -shared`, `objdump -p` |
| Bundle runs with no DOM | 13 checks | `node scripts/android-host-check.mjs` |
| Frame protocol survives JNI | 20 checks | `JniCheck` on a JVM with the real `.so` |
| Tokens resolve to ARGB | `accent` → `#FF4C5BFF`, `bg-page` dark → `#FF0B0C10` | `JniCheck` |
| No pixel literals cross the boundary | regex over the raw frame JSON | `JniCheck` |
| Native dispatch drives the page stack | login → hall → create | `JniCheck` |

The `JniCheck` harness is the important one: it loads the real shared library,
evaluates the real bundle, and drives it the way `OmniActivity` does. It runs in
about a second, which is the whole point of keeping the render path free of
Android APIs until the last moment.

## What is not verified

**The view layer has never been rendered on a device or emulator.** No NDK and no
Gradle are installed on the machine this was written on, so:

- `ViewRenderer` compiles but has not produced a pixel.
- Layout parity with the Web renderer is *designed* (see the mapping table in
  `writing-a-renderer.md`) but not *measured*.
- Touch, scroll and IME behaviour are unexercised.
- `OmniActivity`'s insets handling is written against the documented API but has
  not seen a notch.

Treat the Android side as "structurally complete, visually unproven" until a real
device run exists.

## Open upstream bug

On Windows x86-64 with QuickJS built by MinGW, a process that **frees a runtime
and then creates another one after the first has evaluated the mall bundle**
crashes inside `JS_Eval` with `EXCEPTION_ACCESS_VIOLATION` rather than returning
an exception. It reproduces in roughly 8 of 10 runs.

Established by bisection:

- Pure C, one runtime, real bundle, 10/10 clean.
- Pure C, free then create another runtime *without* running the bundle, 5/5 clean.
- JNI, one runtime, full bundle, dispatch, GC, free — clean.
- JNI, second runtime in the same process — crashes.

The Android shell creates exactly one runtime per process and closes it in
`onDestroy`, so this path is not exercised in production. `JniCheck` is ordered to
avoid it, and says so in a comment rather than silently skipping the case.

If you hit this on a device (for example an activity recreated after a
configuration change that the manifest does not handle), the workaround is to keep
one runtime for the process lifetime rather than one per activity.

## Deliberate choices

**QuickJS, not a home-grown engine.** The reference architecture uses it, it is
small, and it is embeddable without a build toolchain the user has to install. The
alternative — transpiling the logic layer to Kotlin — would have meant a second
codegen and would have broken closures, `this`, and timers.

**Strings across JNI, not object graphs.** The payload is a JSON frame both sides
already agree on. Marshalling view models through JNI is where bridges of this
kind acquire their worst bugs.

**Layout stays native.** `axis`/`spacing`/`alignment`/`grow` map onto
`LinearLayout` at render time, so density, font scale, RTL and safe areas are
decided by Android. This is the entire reason the framework needs no fifth layout
engine.

**Icons are generated, not redrawn.** `IconSet.kt` is produced from
`packages/web/src/icons.ts` by `scripts/emit-icons.mjs`, and both renderers parse
the same SVG path strings. Adding an icon is a one-line change in one file.

## Building for a device

The pieces are in place but untested end to end. What a Gradle module needs:

```kotlin
android {
  externalNativeBuild { cmake { path = file("src/main/cpp/CMakeLists.txt") } }
}
dependencies {
  implementation("androidx.core:core-ktx:1.17.0")
}
```

and the bundle goes into `assets/omni/android.js`. `AndroidManifest.xml` needs
`android:configChanges` if you want the activity to survive rotation without a
runtime restart.
