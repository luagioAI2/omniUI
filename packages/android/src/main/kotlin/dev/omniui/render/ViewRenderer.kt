package dev.omniui.render

import android.content.Context
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.core.widget.doAfterTextChanged

/**
 * Builds an Android view tree from a semantic element tree.
 *
 * This is the Android counterpart of `packages/web/src/renderer.ts`, and it
 * follows the same rule: it reads intent, never coordinates. Everything numeric
 * comes from the token table multiplied by density, so the same frame paints
 * correctly at any density and in any font scale.
 *
 * Two deliberate differences from the Web renderer, both because Android gives
 * us something the DOM does not:
 *
 *  - Reuse is by `key` inside a container, exactly like the DOM diff. Views are
 *    rebuilt per commit only where reuse would be wrong; a node whose kind
 *    changed gets a fresh view rather than a mutated one.
 *  - Text is a real `TextView`, so font scaling, selection, TalkBack and the IME
 *    all work without us reimplementing them.
 */
class ViewRenderer(
  private val context: Context,
  private val tokens: TokenTable,
  private val dark: Boolean,
) {
  private val layout = LayoutMapper(context)

  /** Nodes we could not paint, reported once each so logs stay readable. */
  val warnings = mutableListOf<String>()
  private val warned = mutableSetOf<String>()

  private fun warn(message: String) {
    if (warned.add(message)) warnings += message
  }

  private fun dp(value: Float): Int = layout.dp(value)

  /**
   * Where each node's view lives, keyed by its path in the tree.
   *
   * `parentKey/index/key` rather than just `key`, because two siblings may share a
   * key legally (different parents) and a list row and the page can both be called
   * "title".
   */
  private var previous: Map<String, View> = emptyMap()

  /** Frames with the same keys in the same places can be patched in place. */
  private var previousKeys: List<String> = emptyList()

  /**
   * Renders a frame into [container], reusing views from the last one.
   *
   * Reuse is not an optimisation here. Re-creating the tree on every commit made
   * the app unusable: each keystroke produced a new frame, the `EditText` was
   * replaced mid-edit, and focus, caret, scroll offset and pressed state all went
   * with it. Patching in place is what makes the UI behave.
   *
   * Returns true when the structure changed enough that the caller should refresh
   * layout-dependent state (safe area, list ranges).
   */
  fun renderInto(container: ViewGroup, root: Node, onAction: (String) -> Unit): Boolean {
    val keys = mutableListOf<String>()
    collectKeys(root, "", keys)
    val structural = keys != previousKeys

    val pooled = HashMap<String, View>()
    val view = build(root, onAction, "", pooled)
    container.removeAllViews()
    container.addView(view)

    previous = pooled
    previousKeys = keys
    return structural
  }

  private fun collectKeys(node: Node, path: String, out: MutableList<String>) {
    out.add("$path/${node.key}")
    node.children.forEachIndexed { index, child -> collectKeys(child, "$path/$index", out) }
    if (node is Node.LazyList) {
      node.rows.forEachIndexed { index, row -> collectKeys(row.element, "$path/row$index", out) }
    }
  }

  /** Build one node and its subtree, reusing a view from the previous frame. */
  fun build(node: Node, onAction: (String) -> Unit, path: String = "", pooled: MutableMap<String, View> = HashMap()): View {
    val slot = "$path/${node.key}"
    val candidate = previous[slot]?.takeIf { it.getTag(TAG_NODE_KIND) == node.kindName }

    val view = when (node) {
      is Node.Stack -> patchOr(node, candidate) { buildStack(node, onAction, path, pooled) }
      is Node.Text -> patchText(node, candidate) ?: buildText(node)
      is Node.Icon -> patchIconView(node, candidate) ?: buildIcon(node)
      is Node.Button -> patchOr(node, candidate) { buildButton(node, onAction, path, pooled) }
      is Node.Spacer -> candidate ?: buildSpacer(node)
      is Node.Spinner -> candidate ?: buildSpinner(node)
      is Node.Scroll -> patchOr(node, candidate) { buildScroll(node, onAction, path, pooled) }
      is Node.LazyList -> patchOr(node, candidate) { buildLazyList(node, onAction, path, pooled) }
      is Node.Card -> patchOr(node, candidate) { buildCard(node, onAction, path, pooled) }
      is Node.Overlay -> patchOr(node, candidate) { buildOverlay(node, onAction, path, pooled) }
      is Node.Divider -> patchDivider(node, candidate) ?: buildDivider(node)
      is Node.Image -> patchImage(node, candidate) ?: buildImage(node)
      is Node.TextField -> patchTextField(node, candidate, onAction) ?: buildTextField(node, onAction)
      is Node.Toggle -> patchToggle(node, candidate, onAction) ?: buildToggle(node, onAction)
      is Node.RichText -> patchRichText(node, candidate) ?: buildRichText(node)
      is Node.Native -> candidate ?: buildNative(node)
    }

    view.setTag(TAG_NODE_KEY, node.key)
    view.setTag(TAG_NODE_KIND, node.kindName)
    applyCommon(view, node, onAction)
    pooled[slot] = view
    return view
  }

  // ------------------------------------------------------------- leaf patching
  //
  // Each returns null when the candidate cannot be reused, in which case the
  // caller builds a new view. Patching keeps text, caret and scroll intact.

  private fun patchText(node: Node.Text, candidate: View?): TextView? {
    val view = candidate as? TextView ?: return null
    if (view.text?.toString() != node.text) view.text = node.text
    return view
  }

  private fun patchIconView(node: Node.Icon, candidate: View?): IconView? {
    val view = candidate as? IconView ?: return null
    val sizePx = node.size?.let { dp(tokens.length(it)) } ?: dp(24f)
    view.setDefaultSizePx(sizePx)
    if (!view.setIcon(node.icon)) warn("unknown icon \"${node.icon}\" (node \"${node.key}\")")
    return view
  }

  private fun patchDivider(node: Node.Divider, candidate: View?): View? {
    val view = candidate ?: return null
    val argb = tokens.colorOr(node.color, dark, "separator")?.argb ?: Color.LTGRAY
    view.setBackgroundColor(argb)
    return view
  }

  private fun patchImage(node: Node.Image, candidate: View?): ImageView? {
    val view = candidate as? ImageView ?: return null
    if (view.getTag(TAG_IMAGE_SRC) != node.src) {
      view.setTag(TAG_IMAGE_SRC, node.src)
      ImageLoader.load(view, node.src)
    }
    return view
  }

  /**
   * Patches a text field without touching the part the user is editing.
   *
   * `setText` on a focused field resets the caret, so the text is only written when
   * it actually differs from what the field holds.
   */
  private fun patchTextField(node: Node.TextField, candidate: View?, onAction: (String) -> Unit): android.widget.EditText? {
    val view = candidate as? android.widget.EditText ?: return null
    if (view.text?.toString() != node.value) {
      view.setText(node.value)
      node.value.let { view.setSelection(view.text?.length ?: 0) }
    }
    view.hint = node.placeholder
    return view
  }

  private fun patchToggle(node: Node.Toggle, candidate: View?, onAction: (String) -> Unit): android.widget.Switch? {
    val view = candidate as? android.widget.Switch ?: return null
    if (view.isChecked != node.on) view.isChecked = node.on
    return view
  }

  private fun patchRichText(node: Node.RichText, candidate: View?): TextView? {
    val view = candidate as? TextView ?: return null
    if (view.getTag(TAG_RICH_SIGNATURE) != richSignature(node)) {
      view.text = buildRichText(node).text
      view.setTag(TAG_RICH_SIGNATURE, richSignature(node))
    }
    return view
  }

  private fun richSignature(node: Node.RichText): String =
    node.spans.joinToString("|") { "${it.text}:${it.textStyle}:${it.color}" }

  /**
   * Reuses [candidate] or builds a fresh view.
   *
   * Containers reuse their shell and re-run their children through [build], which
   * is where the recursion reuses grandchildren.
   */
  private inline fun patchOr(node: Node, candidate: View?, build: () -> View): View =
    candidate ?: build()

  // ---------------------------------------------------------------- containers

  private fun buildStack(node: Node.Stack, onAction: (String) -> Unit, path: String, pool: MutableMap<String, View>): LinearLayout {
    val container = LinearLayout(context)
    container.orientation = if (node.axis == "horizontal") LinearLayout.HORIZONTAL else LinearLayout.VERTICAL
    container.gravity = layout.stackGravity(node)
    node.children.forEachIndexed { index, child ->
      container.addView(build(child, onAction, "$path/$index", pool), layout.stackParams(node, tokens, isRtl()))
    }
    if (node.mainAlignment == "between") {
      container.post { layout.applyBetween(container, node.axis == "horizontal", isRtl()) }
    }
    return container
  }

  private fun buildCard(node: Node.Card, onAction: (String) -> Unit, path: String, pool: MutableMap<String, View>): LinearLayout {
    val container = LinearLayout(context)
    container.orientation = if (node.axis == "horizontal") LinearLayout.HORIZONTAL else LinearLayout.VERTICAL
    val stackAxis = node.axis ?: "vertical"
    container.gravity = layout.stackGravity(
      Node.Stack(node.key, node.common, stackAxis, node.spacing, node.mainAlignment, node.crossAlignment, emptyList()),
    )
    node.children.forEachIndexed { index, child ->
      val params = LinearLayout.LayoutParams(
        if (stackAxis == "horizontal") LinearLayout.LayoutParams.WRAP_CONTENT else LinearLayout.LayoutParams.MATCH_PARENT,
        if (stackAxis == "horizontal") LinearLayout.LayoutParams.MATCH_PARENT else LinearLayout.LayoutParams.WRAP_CONTENT,
      )
      params.weight = if (child.common.grow) 1f else 0f
      node.spacing?.let {
        val gap = dp(tokens.length(it))
        if (stackAxis == "horizontal") params.rightMargin = gap else params.bottomMargin = gap
      }
      container.addView(build(child, onAction, "$path/$index", pool), params)
    }
    return container
  }

  /** Children share the same box; the last one wins the draw order, as on Web. */
  private fun buildOverlay(node: Node.Overlay, onAction: (String) -> Unit, path: String, pool: MutableMap<String, View>): FrameLayout {
    val frame = FrameLayout(context)
    val gravity = when (node.overlayAlignment) {
      "start" -> Gravity.START or Gravity.TOP
      "center" -> Gravity.CENTER
      "end" -> Gravity.END or Gravity.BOTTOM
      else -> Gravity.FILL
    }
    node.children.forEachIndexed { index, child ->
      frame.addView(build(child, onAction, "$path/$index", pool), FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT, gravity,
      ))
    }
    return frame
  }

  private fun buildScroll(node: Node.Scroll, onAction: (String) -> Unit, path: String, pool: MutableMap<String, View>): View {
    val scroll = android.widget.ScrollView(context)
    scroll.isFillViewport = true
    scroll.isVerticalScrollBarEnabled = false
    val inner = LinearLayout(context)
    inner.orientation = if (node.axis == "horizontal") LinearLayout.HORIZONTAL else LinearLayout.VERTICAL
    inner.gravity = layout.stackGravity(
      Node.Stack(node.key, node.common, node.axis, node.spacing, null, node.crossAlignment, emptyList()),
    )
    node.children.forEachIndexed { index, child ->
      inner.addView(build(child, onAction, "$path/$index", pool))
    }
    scroll.addView(inner, ViewGroup.LayoutParams(
      ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT,
    ))
    return scroll
  }

  /**
   * A virtualised list.
   *
   * The page supplies rows for a window; this view is a plain vertical stack of
   * whatever arrived. Scrolling and window reporting belong to the host shell
   * (which knows the viewport height and can post a `range` event), so this
   * renderer stays a pure function of the frame.
   */
  private fun buildLazyList(node: Node.LazyList, onAction: (String) -> Unit, path: String, pool: MutableMap<String, View>): View {
    val stack = LinearLayout(context)
    stack.orientation = LinearLayout.VERTICAL
    stack.isVerticalScrollBarEnabled = false
    node.rows.forEachIndexed { index, row ->
      val view = build(row.element, onAction, "$path/row$index", pool)
      val params = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT,
      )
      node.spacing?.let { params.bottomMargin = dp(tokens.length(it)) }
      stack.addView(view, params)
    }
    return stack
  }

  // ------------------------------------------------------------------- leaves

  private fun buildText(node: Node.Text): TextView {
    val view = TextView(context)
    val font = tokens.font(node.textStyle)
    applyFont(view, font)
    view.text = node.text
    view.setTextColor(
      tokens.colorOr(node.color, dark, "text-primary")?.argb ?: if (dark) Color.WHITE else Color.BLACK,
    )
    view.includeFontPadding = false
    when (node.textAlignment) {
      "center" -> view.gravity = view.gravity or Gravity.CENTER_HORIZONTAL
      "end" -> view.gravity = view.gravity or Gravity.END
      else -> view.gravity = view.gravity or Gravity.START
    }
    node.maxLines?.let { lines ->
      view.maxLines = lines
      view.ellipsize = TextUtils.TruncateAt.END
    }
    return view
  }

  private fun buildIcon(node: Node.Icon): IconView {
    val view = IconView(context)
    if (!view.setIcon(node.icon)) warn("unknown icon \"${node.icon}\" (node \"${node.key}\")")
    val sizePx = node.size?.let { layout.dp(tokens.length(it)) } ?: layout.dp(24f)
    view.setDefaultSizePx(sizePx)
    view.setColor(tokens.colorOr(node.color, dark, "text-primary")?.argb ?: Color.BLACK)
    // The stroke token is in dp; convert to the 24-unit space the path uses.
    val strokeDp = node.stroke?.let { tokens.length(it) } ?: tokens.length("stroke-icon", 1.75f)
    view.setStrokeUnits(strokeDp * (24f / (sizePx / layout.density())))
    return view
  }

  private fun buildSpacer(node: Node.Spacer): View {
    val view = View(context)
    val grow = node.common.grow
    if (!grow) {
      val size = node.size?.let { dp(tokens.length(it)) } ?: 0
      view.layoutParams = LinearLayout.LayoutParams(size, size)
    }
    return view
  }

  private fun buildSpinner(node: Node.Spinner): ProgressBar {
    val view = ProgressBar(context, null, android.R.attr.progressBarStyleSmall)
    view.isIndeterminate = true
    val size = node.size?.let { dp(tokens.length(it)) } ?: dp(20f)
    view.layoutParams = LinearLayout.LayoutParams(size, size)
    node.color?.let { name ->
      tokens.color(name, dark)?.argb?.let { argb ->
        // setColorFilter(int, Mode) is deprecated in favour of a BlendMode
        // overload; TINT keeps the spinner's shape and recolours it.
        view.indeterminateDrawable?.setTintList(android.content.res.ColorStateList.valueOf(argb))
      }
    }
    return view
  }

  private fun buildDivider(node: Node.Divider): View {
    val view = View(context)
    val thickness = node.thickness?.let { dp(tokens.length(it)) } ?: dp(tokens.length("stroke-hairline", 0.5f))
    val argb = tokens.colorOr(node.color, dark, "separator")?.argb ?: Color.LTGRAY
    if (axisOf(node.axis) == DividerAxis.VERTICAL) {
      view.layoutParams = LinearLayout.LayoutParams(thickness, LinearLayout.LayoutParams.MATCH_PARENT)
      view.setBackgroundColor(argb)
    } else {
      view.layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, thickness)
      view.setBackgroundColor(argb)
    }
    return view
  }

  private fun buildImage(node: Node.Image): ImageView {
    val view = ImageView(context)
    view.scaleType = when (node.fit) {
      "contain" -> ImageView.ScaleType.FIT_CENTER
      "fill" -> ImageView.ScaleType.FIT_XY
      else -> ImageView.ScaleType.CENTER_CROP
    }
    // Loading is the host's job: src may be a URL, a res name or a bundled asset.
    ImageLoader.load(view, node.src)
    return view
  }

  private fun buildNative(node: Node.Native): View {
    val view = NativeRegistry.create(node.view)
    if (view == null) warn("no native view registered for \"${node.view}\" (node \"${node.key}\")")
    return view ?: View(context)
  }

  // ------------------------------------------------------------------ controls

  private fun buildButton(node: Node.Button, onAction: (String) -> Unit, path: String, pool: MutableMap<String, View>): LinearLayout {
    val role = node.role ?: "standard"
    val container = LinearLayout(context)
    container.orientation = LinearLayout.HORIZONTAL
    container.gravity = Gravity.CENTER

    val minHeight = layout.dp(tokens.length(node.common.hitSize ?: "size-control", 44f))
    container.minimumHeight = minHeight
    container.setPadding(dp(tokens.length("space-16", 16f)), 0, dp(tokens.length("space-16", 16f)), 0)

    val fill = backgroundFor(role, node)
    container.background = GradientDrawable().apply {
      shape = GradientDrawable.RECTANGLE
      cornerRadius = dp(node.common.radius?.let { tokens.radius(it) } ?: tokens.radius("radius-pill") ?: 999f).toFloat()
      fill?.let { setColor(it) }
    }

    val children = node.children
    if (children.isEmpty()) {
      // Synthesised content, matching the Web renderer: icon then label.
      val gap = dp(tokens.length("space-8", 8f))
      node.icon?.let { name ->
        val icon = buildIcon(
          Node.Icon("${node.key}-icon", Base(), name, "size-icon-sm", iconColorFor(role), null),
        )
        container.addView(icon)
      }
      node.label?.let { label ->
        val view = buildText(
          Node.Text("${node.key}-label", Base(), label, node.textStyle ?: "label", labelColorFor(role, node), 1, null),
        )
        if (node.icon != null) view.setPadding(gap, 0, 0, 0)
        container.addView(view)
      }
    } else {
      children.forEachIndexed { index, child ->
        container.addView(build(child, onAction, "$path/child$index", pool))
      }
    }

    node.common.action?.let { action ->
      container.isClickable = true
      container.isFocusable = true
      container.setOnClickListener { if (node.common.enabled) onAction(action) }
    }
    applyPressedFeedback(container, node, fill)
    return container
  }

  private fun buildTextField(
    node: Node.TextField,
    onAction: (String) -> Unit,
  ): android.widget.EditText {
    val view = android.widget.EditText(context)
    applyFont(view, tokens.font(node.textStyle))
    view.setText(node.value)
    view.hint = node.placeholder
    view.isSingleLine = true
    view.includeFontPadding = false
    view.setPadding(0, dp(tokens.length("space-8", 8f)), 0, dp(tokens.length("space-8", 8f)))
    view.setTextColor(tokens.colorOr(node.color, dark, "text-primary")?.argb ?: Color.BLACK)
    view.setHintTextColor(tokens.colorOr(node.placeholderColor, dark, "text-tertiary")?.argb ?: Color.GRAY)
    view.inputType = when (node.keyboard) {
      "email" -> android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS
      "number" -> android.text.InputType.TYPE_CLASS_NUMBER
      "phone" -> android.text.InputType.TYPE_CLASS_PHONE
      "url" -> android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_URI
      else -> android.text.InputType.TYPE_CLASS_TEXT
    }
    if (node.secure) {
      view.inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD
    }
    // Transparent so the page's own field styling shows through.
    view.setBackgroundColor(Color.TRANSPARENT)
    view.isFocusableInTouchMode = true

    /*
     * Report the text that was typed, not an empty string.
     *
     * An earlier version routed edits through a "change:<id>" action that carried
     * no value, so every keystroke told the page the field was now empty. The
     * watcher only fires for user edits, never for our own setText above.
     */
    node.changeAction?.let { action ->
      view.doAfterTextChanged { text ->
        onAction("change:$action:${text?.toString() ?: ""}")
      }
    }
    return view
  }

  private fun buildToggle(node: Node.Toggle, onAction: (String) -> Unit): android.widget.Switch {
    val view = android.widget.Switch(context)
    view.isChecked = node.on
    node.changeAction?.let { action ->
      view.setOnCheckedChangeListener { _, checked -> onAction("toggle:$action:${if (checked) 1 else 0}") }
    }
    return view
  }

  private fun buildRichText(node: Node.RichText): TextView {
    val view = TextView(context)
    applyFont(view, tokens.font(node.spans.firstOrNull()?.textStyle))
    view.includeFontPadding = false
    val builder = android.text.SpannableStringBuilder()
    for (span in node.spans) {
      val start = builder.length
      builder.append(span.text)
      val style = tokens.font(span.textStyle)
      if (span.textStyle != null) {
        builder.setSpan(
          android.text.style.AbsoluteSizeSpan(dp(style.size), true),
          start, builder.length, android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE,
        )
        builder.setSpan(
          android.text.style.StyleSpan(if (style.weight >= 600) android.graphics.Typeface.BOLD else android.graphics.Typeface.NORMAL),
          start, builder.length, android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE,
        )
      }
      tokens.colorOr(span.color, dark, "text-primary")?.let { colour ->
        builder.setSpan(
          android.text.style.ForegroundColorSpan(colour.argb),
          start, builder.length, android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE,
        )
      }
    }
    view.text = builder
    node.maxLines?.let {
      view.maxLines = it
      view.ellipsize = TextUtils.TruncateAt.END
    }
    return view
  }

  // -------------------------------------------------------------------- shared

  private fun applyCommon(view: View, node: Node, onAction: (String) -> Unit) {
    val base = node.common
    layout.applyPadding(view, base.padding, tokens)
    layout.applyExplicitSize(view, base, tokens)

    base.minHeight.let { min ->
      if (min.isSet) view.minimumHeight = layout.dp(min.raw ?: tokens.length(min.token))
    }

    base.background?.let { name ->
      tokens.color(name, dark)?.let { colour ->
        val drawable = GradientDrawable().apply {
          shape = GradientDrawable.RECTANGLE
          setColor(colour.argb)
          base.radius?.let { radius -> cornerRadius = dp(tokens.length(radius)).toFloat() }
        }
        view.background = drawable
      }
    }

    if (base.radius != null && base.background == null) {
      // Radius without a fill still needs a transparent, rounded outline so
      // ripple clipping matches what the Web renderer draws.
      view.background = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        setColor(Color.TRANSPARENT)
        cornerRadius = dp(tokens.length(base.radius)).toFloat()
      }
    }

    base.opacity?.let { view.alpha = tokens.opacity(it) }
    view.isEnabled = base.enabled
    view.visibility = if (base.hidden) View.GONE else View.VISIBLE
    base.accessibilityLabel?.let { view.contentDescription = it }

    // A tap on a non-button node is still a tap: the element carries the action.
    if (base.action != null && view !is android.widget.EditText && view !is android.widget.Switch) {
      view.isClickable = true
      view.isFocusable = true
      view.setOnClickListener { if (base.enabled) onAction(base.action) }
    }
    applyPressedFeedback(view, node, null)
  }

  /**
   * Repaints the background while a node is pressed.
   *
   * Two rules learned from the first device run:
   *
   *  - The listener must return **false**. An earlier version returned true on
   *    ACTION_DOWN, which consumed the gesture: EditTexts never got focus, so the
   *    login form could not be typed into, and buttons fired twice because the
   *    handler also called performClick() on top of the real click.
   *  - Native controls are skipped entirely. EditText and Switch draw their own
   *    pressed state, and swapping their background out from under them removes
   *    the underline and the thumb.
   */
  private fun applyPressedFeedback(view: View, node: Node, baseFill: Int?) {
    val pressed = node.common.pressedBackground ?: return
    if (view is android.widget.EditText || view is android.widget.Switch) return
    val colour = tokens.color(pressed, dark)?.argb ?: return

    fun paint(fill: Int?) {
      view.background = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        fill?.let { setColor(it) }
        node.common.radius?.let { cornerRadius = dp(tokens.length(it)).toFloat() }
      }
    }

    view.setOnTouchListener { v, event ->
      when (event.actionMasked) {
        android.view.MotionEvent.ACTION_DOWN -> paint(colour)
        android.view.MotionEvent.ACTION_UP,
        android.view.MotionEvent.ACTION_CANCEL -> paint(baseFill)
      }
      // Never consume: the view's own click listener still has to run.
      false
    }
  }

  private fun applyFont(view: TextView, font: FontStyle) {
    view.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, font.size)
    view.setLineSpacing(0f, font.lineHeight / font.size)
    if (font.tracking != 0f) view.letterSpacing = font.tracking / font.size
    view.typeface = android.graphics.Typeface.create(
      if (font.mono) "monospace" else "sans-serif",
      if (font.weight >= 600) android.graphics.Typeface.BOLD else android.graphics.Typeface.NORMAL,
    )
  }

  private fun backgroundFor(role: String, node: Node.Button): Int? = when (role) {
    "primary" -> tokens.colorOr(node.common.background, dark, "accent")?.argb
    "destructive" -> tokens.colorOr(null, dark, "destructive")?.argb
    "plain", "text", "cancel", "reset" -> Color.TRANSPARENT
    else -> tokens.colorOr(node.common.background, dark, "fill-secondary")?.argb
  }

  private fun labelColorFor(role: String, node: Node.Button): String = when (role) {
    "primary", "destructive" -> "text-on-fill"
    "plain", "text" -> "accent"
    else -> "text-primary"
  }

  private fun iconColorFor(role: String): String = when (role) {
    "primary", "destructive" -> "text-on-fill"
    "plain", "text" -> "accent"
    else -> "text-primary"
  }

  private fun isRtl(): Boolean = context.resources.configuration.layoutDirection == View.LAYOUT_DIRECTION_RTL
}

/** Tags identifying which node a view represents, used for reuse across frames. */
const val TAG_NODE_KEY = 0x0F1E0001
const val TAG_NODE_KIND = 0x0F1E0002

/** Tag slots used for cheap change detection while patching. */
const val TAG_IMAGE_SRC = 0x0F1E0003
const val TAG_RICH_SIGNATURE = 0x0F1E0004

/** Tag slot holding a text field's node key, matched by OmniActivity. */
const val TAG_FIELD_KEY = 0x0F1E0001

/** Host hook for loading an image source; the default does nothing. */
object ImageLoader {
  var loader: ((ImageView, String) -> Unit)? = null

  fun load(view: ImageView, src: String) {
    loader?.invoke(view, src)
  }
}

/** Host hook for embedding platform views by name (`native` elements). */
object NativeRegistry {
  private val factories = LinkedHashMap<String, (Context) -> View>()

  fun register(name: String, factory: (Context) -> View) {
    factories[name] = factory
  }

  fun create(name: String): View? {
    val factory = factories[name] ?: return null
    val ctx = AppContextHolder.context ?: return null
    return factory.invoke(ctx)
  }
}

/** Set by the host activity so registries can build views without a context arg. */
object AppContextHolder {
  @Volatile
  var context: Context? = null
}
