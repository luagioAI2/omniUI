package dev.omniui.android

import android.app.Activity
import android.content.res.Configuration
import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.Toast
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import dev.omniui.quickjs.QuickJs
import dev.omniui.render.AppContextHolder
import dev.omniui.render.Frame
import dev.omniui.render.Node
import dev.omniui.render.TokenTable
import dev.omniui.render.TAG_FIELD_KEY
import dev.omniui.render.ViewRenderer
import org.json.JSONObject

/**
 * A generic activity that renders whatever page stack the JS bundle drives.
 *
 * Deliberately generic: one activity per app, not one per screen. Pages,
 * navigation and state all live in the bundle, so adding a screen never means
 * adding an Android component or a manifest entry.
 *
 * Subclasses supply the bundle (see [bundleAsset]).
 */
abstract class OmniActivity : Activity(), OmniHost.Listener {

  private lateinit var root: FrameLayout
  private lateinit var container: FrameLayout
  private lateinit var statusBarFill: View
  private lateinit var navBarFill: View
  private lateinit var errorText: TextView

  private var runtime: QuickJs? = null
  private var host: OmniHost? = null
  private var tokens: TokenTable = TokenTable.EMPTY
  private var lastFrame: Frame? = null
  private var dark: Boolean = false

  /** Real insets, in pixels, measured after the first layout pass. */
  private var insetTop = 0
  private var insetBottom = 0

  /** Asset path of the compiled bundle, e.g. `omni/android.js`. */
  protected open val bundleAsset: String = "omni/android.js"

  /** Called once the view hierarchy exists, before the runtime starts. */
  protected open fun onShellReady(root: FrameLayout) = Unit

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    AppContextHolder.context = applicationContext
    dark = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
      Configuration.UI_MODE_NIGHT_YES

    // Edge-to-edge is the only layout that can honour `screenEdges`; without it
    // the system paints our background and the page's topFill is never visible.
    WindowCompat.setDecorFitsSystemWindows(window, false)

    root = FrameLayout(this)
    statusBarFill = View(this)
    navBarFill = View(this)
    container = FrameLayout(this)
    errorText = TextView(this).apply {
      setTextColor(Color.WHITE)
      setBackgroundColor(Color.rgb(150, 20, 20))
      textSize = 13f
      setPadding(40, 40, 40, 40)
      visibility = View.GONE
    }

    root.addView(container, FrameLayout.LayoutParams(
      ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT,
    ))
    root.addView(statusBarFill, FrameLayout.LayoutParams(
      ViewGroup.LayoutParams.MATCH_PARENT, 0,
    ).apply { gravity = android.view.Gravity.TOP })
    root.addView(navBarFill, FrameLayout.LayoutParams(
      ViewGroup.LayoutParams.MATCH_PARENT, 0,
    ).apply { gravity = android.view.Gravity.BOTTOM })
    root.addView(errorText, FrameLayout.LayoutParams(
      ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT,
    ).apply { gravity = android.view.Gravity.BOTTOM })
    setContentView(root)

    // The safe area is a measurement, not a constant: a hard-coded 24dp status
    // bar is wrong on every device with a notch or a fold.
    ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
      if (bars.top != insetTop || bars.bottom != insetBottom) {
        insetTop = bars.top
        insetBottom = bars.bottom
        lastFrame?.let { applySafeArea(it) }
      }
      insets
    }

    /*
     * Back is routed through the page stack, not the activity stack: popping a page
     * must not destroy the platform component that renders it.
     *
     * `OnBackInvokedDispatcher` only exists from API 33. Calling it unconditionally
     * compiles cleanly and then dies at launch on anything older with
     * NoSuchMethodError — which is exactly what happened the first time this ran on
     * an API 30 emulator. Older releases fall back to `onBackPressed` below.
     */
    if (android.os.Build.VERSION.SDK_INT >= 33) {
      registerPredictiveBack()
    }

    onShellReady(root)
    // Boot first: the layout listener fires on the next frame and needs `host` to
    // be ready. Registering it before `boot()` meant the first callback ran while
    // `host` was still null, and the only retry (onResume) reports a stale size.
    boot()
    reportViewportWhenMeasured()
  }

  private fun boot() {
    val bundle = try {
      assets.open(bundleAsset).bufferedReader().use { it.readText() }
    } catch (error: Exception) {
      showError("bundle missing: $bundleAsset (${error.message})")
      return
    }

    val js = QuickJs.create()
    runtime = js
    val omnihost = OmniHost(js, this)
    host = omnihost
    try {
      omnihost.start(bundle, bundleAsset)
    } catch (error: Throwable) {
      showError("boot failed: ${error.message}")
    }
  }

  /**
   * Dumps what the runtime actually sees, once, after boot.
   *
   * Written because "committed no frame" and "host call returned nothing" looked
   * like two bugs while being one: the bundle ran but the object the shell looks
   * up was not reachable. Asking the runtime directly beats guessing.
   */
  private fun diagnoseRuntime() {
    val js = runtime ?: return
    val probe = """
      (function(){
        var out = [];
        out.push('typeof __omniHost=' + typeof globalThis.__omniHost);
        out.push('typeof OmniAndroid=' + typeof globalThis.OmniAndroid);
        var names = [];
        for (var k in globalThis) { if (k.indexOf('omni') >= 0 || k.indexOf('Omni') >= 0) names.push(k); }
        out.push('globals=' + names.join(','));
        return out.join(' | ');
      })();
    """.trimIndent()
    val result = try {
      js.eval(probe, "diagnose.js")
    } catch (error: Throwable) {
      "probe failed: ${error.message}"
    }
    android.util.Log.i("OmniUI", "diagnose: $result")
  }

  // --------------------------------------------------------------- callbacks

  override fun onTokens(tokens: TokenTable) {
    this.tokens = tokens
    tokens.warnings.forEach { warn(it) }
  }

  override fun onFrame(frame: Frame, tokens: TokenTable) {
    this.tokens = tokens
    val renderer = ViewRenderer(this, tokens, dark)
    /*
     * The renderer reuses views from the previous frame by key, so focus, caret,
     * scroll position and pressed state survive. An earlier version rebuilt the
     * tree here on every commit; typing into the login form then lost the field
     * mid-keystroke and the keyboard closed itself.
     */
    val structural = renderer.renderInto(container, frame.root) { action -> onAction(action) }
    renderer.warnings.forEach { warn(it) }

    lastFrame = frame
    applySafeArea(frame)
    applyAppearance(frame)
    // List ranges depend on the viewport and the tree; only re-report when the
    // structure changed, otherwise a range report would produce a frame that
    // produces a range report.
    if (structural) reportRanges(frame, container)
  }

  override fun onEffect(effect: JSONObject) {
    when (effect.optString("kind")) {
      "toast" -> Toast.makeText(this, effect.optString("message"), Toast.LENGTH_SHORT).show()
      "haptic" -> root.performHapticFeedback(
        if (effect.optString("style") == "light") {
          android.view.HapticFeedbackConstants.KEYBOARD_TAP
        } else {
          android.view.HapticFeedbackConstants.VIRTUAL_KEY
        },
      )
      "clipboardWrite" -> {
        val clipboard = getSystemService(CLIPBOARD_SERVICE) as android.content.ClipboardManager
        clipboard.setPrimaryClip(
          android.content.ClipData.newPlainText("omniui", effect.optString("text")),
        )
      }
      "openLink" -> {
        val url = android.net.Uri.parse(effect.optString("url"))
        startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, url))
      }
      "log" -> warn("log: ${effect.optString("message")}")
    }
  }

  override fun onLog(level: String, message: String) {
    if (level == "error") showError(message) else android.util.Log.println(
      if (level == "warn") android.util.Log.WARN else android.util.Log.INFO, "OmniUI", message,
    )
  }

  // ------------------------------------------------------------------ traits

  /**
   * `topFill` / `bottomFill` paint the area the page asked to extend into;
   * everything else keeps its content out of the system bars.
   */
  /**
   * Applies the safe area, touching layout only when something actually changed.
   *
   * The unconditional `setPadding` + `requestLayout` here was the reason the
   * keyboard kept closing: showing the IME changes the insets, which rebuilt the
   * layout, which dropped focus from the field the user was typing into. Padding
   * that is already correct must not request a new pass.
   */
  private fun applySafeArea(frame: Frame) {
    val top = if (frame.topFill != null) insetTop else 0
    val bottom = if (frame.bottomFill != null) insetBottom else 0

    fun setHeight(view: View, height: Int) {
      val params = view.layoutParams as FrameLayout.LayoutParams
      if (params.height != height) {
        params.height = height
        view.layoutParams = params
      }
    }
    setHeight(statusBarFill, top)
    setHeight(navBarFill, bottom)
    tokens.color(frame.topFill, dark)?.let { statusBarFill.setBackgroundColor(it.argb) }
    tokens.color(frame.bottomFill, dark)?.let { navBarFill.setBackgroundColor(it.argb) }

    // Content always respects the bars; a page that fills them is already covered
    // by the fill views, so only the remainder is padded here.
    if (container.paddingTop != insetTop || container.paddingBottom != insetBottom) {
      container.setPadding(0, insetTop, 0, insetBottom)
    }
  }

  private fun applyAppearance(frame: Frame) {
    frame.title?.let { title = it }
    val wantDark = when (frame.appearance) {
      "dark" -> true
      "light" -> false
      else -> (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
        Configuration.UI_MODE_NIGHT_YES
    }
    if (wantDark != dark) {
      dark = wantDark
      host?.setScheme(dark)
    }
    // Icons in the system bars must contrast with whatever the page painted there.
    /*
     * `window.insetsController` is API 30+ and its constants are too. The compat
     * controller does the same thing on every release and, unlike a raw API call,
     * cannot compile into a NoSuchMethodError on the min-Sdk-24 devices this app
     * still supports.
     */
    WindowInsetsControllerCompat(window, window.decorView).apply {
      isAppearanceLightStatusBars = !dark
      isAppearanceLightNavigationBars = !dark
    }
  }

  /**
   * Report visible ranges for lazy lists.
   *
   * The viewport height only exists after layout, and the page needs to know how
   * many rows fit. Estimates are fine here: the list corrects itself as real
   * heights arrive through later range reports.
   */
  private fun reportRanges(frame: Frame, view: View) {
    view.post { walkLists(frame.root, view) }
  }

  private fun walkLists(node: Node, view: View) {
    if (node is Node.LazyList) {
      val density = resources.displayMetrics.density
      val estimate = (node.estimatedRowHeight?.let { tokens.lengthOrNull(it) } ?: 72f) * density
      val viewport = (container.height - container.paddingTop - container.paddingBottom).toFloat()
      val perScreen = if (estimate > 0f) (viewport / estimate).toInt() else 6
      val last = minOf(node.rowCount - 1, node.rows.size - 1 + perScreen)
      host?.dispatchRange(node.key, 0, maxOf(0, last), node.rowCount)
      return
    }
    if (view !is ViewGroup) return
    val children = node.children
    for (index in children.indices) {
      if (index < view.childCount) walkLists(children[index], view.getChildAt(index))
    }
  }

  // ------------------------------------------------------------------- input

  private fun onAction(action: String) {
    // Composite ids carry both the element id and the intent, which keeps the
    // bridge at four channels instead of one per event kind.
    when {
      /*
       * "change:<id>:<value>" — the value travels in the action string because the
       * bridge passes one string per call. Sending an empty value here would reset
       * the page's state on every keystroke.
       */
      action.startsWith("change:") -> {
        val rest = action.removePrefix("change:")
        val split = rest.indexOf(':')
        val id = if (split > 0) rest.substring(0, split) else rest
        val value = if (split > 0) rest.substring(split + 1) else ""
        host?.dispatchChange(id, value)
      }
      action.startsWith("toggle:") -> {
        val rest = action.removePrefix("toggle:")
        val split = rest.lastIndexOf(':')
        val id = if (split > 0) rest.substring(0, split) else rest
        host?.dispatchToggle(id, split > 0 && rest.substring(split + 1) == "1")
      }
      else -> host?.dispatchAction(action)
    }
  }

  /**
   * Registers the API 33+ back callback.
   *
   * Isolated in its own method so the `OnBackInvokedDispatcher` class is only
   * resolved on releases that have it — a plain `if` in `onCreate` still verifies
   * the class at load time on some runtimes.
   */
  @android.annotation.TargetApi(33)
  private fun registerPredictiveBack() {
    onBackInvokedDispatcher.registerOnBackInvokedCallback(
      android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,
    ) { goBack() }
  }

  /** Back handling for API 24–32, where the dispatcher does not exist. */
  @Deprecated("Superseded by OnBackInvokedDispatcher on API 33+")
  override fun onBackPressed() {
    goBack()
  }

  /**
   * Walks the live tree for the field that currently has focus.
   *
   * Returns the view plus its selection, so a rebuild can put the caret back where
   * the user left it rather than jumping to the end.
   */
  private fun findFocusedField(root: View): android.widget.EditText? {
    if (root is android.widget.EditText && root.hasFocus()) return root
    if (root is ViewGroup) {
      for (index in 0 until root.childCount) {
        findFocusedField(root.getChildAt(index))?.let { return it }
      }
    }
    return null
  }

  private fun findFieldByKey(root: View, key: String): android.widget.EditText? {
    if (root is android.widget.EditText && root.getTag(TAG_FIELD_KEY) == key) return root
    if (root is ViewGroup) {
      for (index in 0 until root.childCount) {
        findFieldByKey(root.getChildAt(index), key)?.let { return it }
      }
    }
    return null
  }

  companion object {
    /**
     * Tag slot holding a field's node key.
     *
     * A plain constant rather than an `R.id`: the renderer lives in a library
     * package that has no resources of its own, and a tag is just an integer.
     */
    const val FIELD_KEY_TAG = 0x0F1E0001
  }

  private fun goBack() {
    if (lastFrame?.backGesture == false) return
    host?.dispatchBack()
  }

  /*
   * The viewport is reported from a global layout listener, not from onResume.
   *
   * `onResume` runs before the first layout pass, so `container.width` is still 0 —
   * and `setViewport` ignores a size that has not changed, so reporting 0x0 there
   * means no render is ever requested and the screen stays blank. That is exactly
   * what the first device run showed: bundle booted, host reachable, zero frames.
   */
  private var lastWidth = 0
  private var lastHeight = 0

  private fun reportViewportWhenMeasured() {
    root.viewTreeObserver.addOnGlobalLayoutListener {
      val width = container.width - container.paddingLeft - container.paddingRight
      val height = container.height - container.paddingTop - container.paddingBottom
      if (width <= 0 || height <= 0) return@addOnGlobalLayoutListener
      if (width == lastWidth && height == lastHeight) return@addOnGlobalLayoutListener
      lastWidth = width
      lastHeight = height
      host?.setScheme(dark)
      host?.setViewport(width, height)
    }
  }

  override fun onResume() {
    super.onResume()
    // A no-op until layout has produced a real size; the listener above is the
    // authoritative source.
    if (lastWidth > 0 && lastHeight > 0) host?.setViewport(lastWidth, lastHeight)
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    val systemDark = (newConfig.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
      Configuration.UI_MODE_NIGHT_YES
    // A page that pins its own appearance wins; otherwise follow the system.
    if (systemDark != dark && lastFrame?.appearance == null) {
      dark = systemDark
      host?.setScheme(dark)
    }
  }

  override fun onDestroy() {
    super.onDestroy()
    runtime?.close()
    runtime = null
    host = null
  }

  private fun showError(message: String) {
    android.util.Log.e("OmniUI", message)
    errorText.text = message
    errorText.visibility = View.VISIBLE
  }

  private fun warn(message: String) {
    android.util.Log.w("OmniUI", message)
  }
}
