# Building and running the Android app

The APK is a real build: QuickJS compiled from the vendored C for both ABIs, the
JS bundle in assets, the Kotlin renderer in dex. It installs and runs.

```bash
node scripts/build-apk.mjs                       # arm64-v8a + x86_64 (phone + emulator)
node scripts/build-apk.mjs --abi x86_64          # emulator only, smaller
# → build/apk/omniui-mall-debug-<abis>.apk
```

Install:

```bash
adb install -r build/apk/omniui-mall-debug-arm64-v8a+x86_64.apk
```

## What it takes

| Requirement | Why |
| --- | --- |
| JDK 21 | AGP 8.13 and the Kotlin plugin both accept it; 17 works but is untested here |
| Android SDK 36 + build-tools 36.0.0 | `compileSdk 36`, `minSdk 24`, `targetSdk 36` |
| **NDK 27.2.12479018** | the QuickJS bridge is C; Gradle cannot link `libomni_quickjs.so` without it |
| Gradle 8.14.3 | from the wrapper, already in `~/.gradle/wrapper/dists` |

`scripts/build-apk.mjs` checks all four and fails with the exact command to fix
what is missing, rather than a Gradle stack trace.

## What the first device run found

The build compiled, installed and launched — and then failed five times in a row.
Each failure is now fixed, but they are worth listing because every one of them
was invisible to the compiler, to the JVM-level tests, and to the emulator's
screenshot of a *different* app that I mistook for ours for several rounds.

| Symptom | Cause | Fix |
| --- | --- | --- |
| `ClassNotFoundException: MainActivity` | no Kotlin plugin; AGP silently ignores `.kt` files | added `kotlin-gradle-plugin` + `kotlinOptions.jvmTarget` |
| `NoSuchMethodError: getOnBackInvokedDispatcher` | API 33 call on an API 30 emulator with `minSdk 24` | version gate + `onBackPressed` fallback |
| `FORTIFY: prevented 10-byte write into 8-byte buffer` | `malloc(8)` then `strcpy("undefined")` — 10 bytes with the NUL | `strdup`, two sites |
| blank screen, "committed no frame" | viewport reported from `onResume`, before layout, so `setViewport(0,0)` early-returned | report from an `OnGlobalLayoutListener` |
| nothing tappable, keyboard never opened | `applyPressedFeedback` returned `true` on `ACTION_DOWN`, swallowing the gesture | return `false`; skip `EditText`/`Switch` |
| text never accumulated | the whole view tree was rebuilt per commit, so each keystroke replaced the focused `EditText` | key-based view reuse in `ViewRenderer` |
| typing still lost | `TextWatcher` was missing and `change:` events carried an empty string | real watcher, value travels in the event |

The FORTIFY one is the clearest argument for testing on a device: the same code
ran fine for hours against host glibc, which rounds `malloc(8)` up to a larger
chunk. Android's hardened allocator refuses, and the app dies.

## What works now

Verified on the emulator (API 30, x86_64):

- boot: QuickJS runtime, bundle evaluated, first frame painted
- the login screen renders: hero image, tokens, fonts, spacing all correct
- tapping the phone field focuses it and opens the **numeric** keyboard
  (`keyboard: 'phone'` → `TYPE_CLASS_PHONE`)
- typing puts digits in the field
- tapping 登录 runs validation and the error text appears — which proves the
  whole path: touch → action → JS → new frame → incremental view update

## What is not verified

- **Only the login screen has been driven end to end.** The hall (virtualised
  list, filtering) and the create flow (spinner, points) render in code but have
  not been exercised on a device.
- **Text input was verified one keystroke at a time.** `adb shell input text`
  does not deliver to a custom `EditText` on this emulator, so every digit was a
  separate `tap` on the on-screen keypad. Typing a full number in one gesture has
  not been shown.
- **Rotation, dark mode and font scaling** are implemented but untested.
- **Performance** was never measured. The recycler avoids rebuilding, but no frame
  timing exists.

`docs/android-renderer.md` covers the renderer's own status, including one open
upstream QuickJS bug.
