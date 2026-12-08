package dev.omniui.android

import android.app.Activity
import android.content.res.Configuration
import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsetsController
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.Toast
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import dev.omniui.quickjs.QuickJs
import dev.omniui.render.AppContextHolder
import dev.omniui.render.Frame
import dev.omniui.render.Node
import dev.omniui.render.TokenTable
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

    // Back is routed through the page stack, not through the activity stack:
    // popping a page must not destroy the platform component that renders it.
    onBackInvokedDispatcher.registerOnBackInvokedCallback(
      android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,
    ) { goBack() }

    onShellReady(root)
    boot()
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

  // --------------------------------------------------------------- callbacks

  override fun onTokens(tokens: TokenTable) {
    this.tokens = tokens
    tokens.warnings.forEach { warn(it) }
  }

  override fun onFrame(frame: Frame, tokens: TokenTable) {
    this.tokens = tokens
    val renderer = ViewRenderer(this, tokens, dark)
    val view = renderer.render(frame.root) { action -> onAction(action) }
    renderer.warnings.forEach { warn(it) }

    container.removeAllViews()
    container.addView(view, FrameLayout.LayoutParams(
      ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT,
    ))
    lastFrame = frame
    applySafeArea(frame)
    applyAppearance(frame)
    reportRanges(frame, view)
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
  private fun applySafeArea(frame: Frame) {
    val top = if (frame.topFill != null) insetTop else 0
    val bottom = if (frame.bottomFill != null) insetBottom else 0

    (statusBarFill.layoutParams as FrameLayout.LayoutParams).height = top
    (navBarFill.layoutParams as FrameLayout.LayoutParams).height = bottom
    tokens.color(frame.topFill, dark)?.let { statusBarFill.setBackgroundColor(it.argb) }
    tokens.color(frame.bottomFill, dark)?.let { navBarFill.setBackgroundColor(it.argb) }

    // Content always respects the bars; a page that fills them is already covered
    // by the fill views, so only the remainder is padded here.
    container.setPadding(0, insetTop, 0, insetBottom)
    root.requestLayout()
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
    window.insetsController?.setSystemBarsAppearance(
      if (dark) 0 else WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS,
      WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS,
    )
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
      action.startsWith("change:") -> host?.dispatchChange(action.removePrefix("change:"), "")
      action.startsWith("toggle:") -> {
        val rest = action.removePrefix("toggle:")
        val split = rest.lastIndexOf(':')
        val id = if (split > 0) rest.substring(0, split) else rest
        host?.dispatchToggle(id, split > 0 && rest.substring(split + 1) == "1")
      }
      else -> host?.dispatchAction(action)
    }
  }

  private fun goBack() {
    if (lastFrame?.backGesture == false) return
    host?.dispatchBack()
  }

  override fun onResume() {
    super.onResume()
    host?.setViewport(container.width, container.height)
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
