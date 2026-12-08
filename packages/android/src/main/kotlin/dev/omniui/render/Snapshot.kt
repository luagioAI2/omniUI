package dev.omniui.render

import org.json.JSONArray
import org.json.JSONObject

/**
 * Cross-platform equivalence snapshot, produced on the native side.
 *
 * The Web renderer emits the same shape from `packages/core/src/snapshot.ts`, and
 * the two are compared by `scripts/check-consistency.mjs`. Matching snapshots mean
 * both platforms read the same intent — not that they produce identical pixels,
 * which they should not: flexbox and LinearLayout are allowed to disagree about a
 * subpixel.
 *
 * This lives in the renderer package (not only in tests) because it is also the
 * debugging tool for "why does this screen look different on Android": dump both
 * snapshots and diff them.
 */
object Snapshot {

  /** Serialises a frame's tree into the comparable form. */
  fun of(root: Node, tokens: TokenTable, dark: Boolean = false): JSONObject {
    val node = visit(root, tokens, dark)
    return JSONObject().put("root", node)
  }

  private fun visit(node: Node, tokens: TokenTable, dark: Boolean): JSONObject {
    val layout = JSONObject()
    val style = JSONObject()

    when (node) {
      is Node.Stack -> {
        layout.put("axis", node.axis)
        node.spacing?.let { layout.put("spacing", tokenOrRaw(it, tokens)) }
        node.mainAlignment?.let { layout.put("mainAlignment", it) }
        node.crossAlignment?.let { layout.put("crossAlignment", it) }
      }
      is Node.Card -> {
        node.axis?.let { layout.put("axis", it) }
        node.spacing?.let { layout.put("spacing", tokenOrRaw(it, tokens)) }
        node.mainAlignment?.let { layout.put("mainAlignment", it) }
        node.crossAlignment?.let { layout.put("crossAlignment", it) }
      }
      is Node.Scroll -> {
        layout.put("axis", node.axis)
        node.spacing?.let { layout.put("spacing", tokenOrRaw(it, tokens)) }
        node.crossAlignment?.let { layout.put("crossAlignment", it) }
      }
      is Node.Overlay -> node.overlayAlignment?.let { layout.put("overlayAlignment", it) }
      is Node.Divider -> node.axis?.let { layout.put("axis", it) }
      is Node.Text -> {
        node.textAlignment?.let { layout.put("textAlignment", it) }
        node.maxLines?.let { layout.put("maxLines", it) }
      }
      is Node.RichText -> {
        node.textAlignment?.let { layout.put("textAlignment", it) }
        node.maxLines?.let { layout.put("maxLines", it) }
      }
      is Node.Image -> node.fit?.let { layout.put("fit", it) }
      is Node.LazyList -> {
        layout.put("rowCount", node.rowCount)
        node.spacing?.let { layout.put("spacing", tokenOrRaw(it, tokens)) }
      }
      else -> Unit
    }

    applyBase(layout, style, node.common, tokens, dark)

    when (node) {
      is Node.Text -> {
        style.put("color", colour(node.color ?: "text-primary", tokens, dark))
        node.textStyle?.let { style.put("font", fontOf(it, tokens)) }
      }
      is Node.Icon -> {
        style.put("color", colour(node.color ?: "text-primary", tokens, dark))
        node.size?.let { style.put("size", tokenOrRaw(it, tokens)) }
      }
      is Node.Button -> {
        node.role?.let { style.put("role", it) }
        style.put("color", colour(node.color ?: "text-primary", tokens, dark))
        node.textStyle?.let { style.put("font", fontOf(it, tokens)) }
      }
      is Node.Divider -> node.color?.let { style.put("color", colour(it, tokens, dark)) }
      is Node.RichText -> Unit
      else -> Unit
    }

    // Span styles are part of the intent: two ends that disagree about a span's
    // colour are not equivalent, even if the text matches.
    if (node is Node.RichText) {
      val spans = JSONArray()
      for (span in node.spans) {
        spans.put(
          JSONObject()
            .put("text", span.text)
            .put("style", span.textStyle?.let { fontOf(it, tokens) } ?: "inherit")
            .put("color", span.color?.let { colour(it, tokens, dark) } ?: "inherit"),
        )
      }
      style.put("spans", spans)
    }

    val children = JSONArray()
    val kids = when (node) {
      is Node.LazyList -> node.rows.map { it.element }
      else -> node.children
    }
    for (child in kids) children.put(visit(child, tokens, dark))

    return JSONObject()
      .put("kind", node.kindName)
      .put("key", node.key)
      // Sorted, so an equivalent tree always serialises identically; otherwise a
      // diff would report key order as a difference.
      .put("layout", sorted(layout))
      .put("style", sorted(style))
      .put("children", children)
  }

  private fun applyBase(
    layout: JSONObject,
    style: JSONObject,
    base: Base,
    tokens: TokenTable,
    dark: Boolean,
  ) {
    if (base.grow) layout.put("grow", true)
    if (base.shrink) layout.put("shrink", true)

    for ((name, size) in listOf("width" to base.width, "height" to base.height, "minHeight" to base.minHeight)) {
      if (!size.isSet) continue
      val raw = size.raw ?: tokens.lengthOrNull(size.token)
      layout.put(name, if (raw != null) number(raw) else (size.token ?: 0f))
    }

    val padding = mutableListOf<String>()
    listOf(
      "top" to base.padding.top,
      "leading" to base.padding.leading,
      "bottom" to base.padding.bottom,
      "trailing" to base.padding.trailing,
    ).forEach { (edge, token) ->
      if (token != null) {
        val resolved = tokens.lengthOrNull(token)
        padding.add(if (resolved != null) "$edge=${number(resolved)}" else "$edge=$token")
      }
    }
    if (padding.isNotEmpty()) layout.put("padding", padding.joinToString(","))

    base.background?.let { style.put("background", colour(it, tokens, dark)) }
    base.radius?.let { style.put("radius", tokens.lengthOrNull(it) ?: it) }
    base.opacity?.let { style.put("opacity", tokens.opacity(it)) }
    base.shadow?.let { style.put("shadow", it) }
    base.hitSize?.let { style.put("hitSize", tokens.lengthOrNull(it) ?: it) }
  }

  private fun tokenOrRaw(token: String, tokens: TokenTable): Any =
    tokens.lengthOrNull(token) ?: token

  /**
   * Formats a colour the way the Web snapshot does: `rgba(r,g,b,a)` when the
   * alpha is not opaque, `#RRGGBB` otherwise.
   *
   * Alpha must survive the comparison. A token like `accent-soft` is
   * `rgba(76,91,255,0.10)`, and reporting it as `#4C5BFF` would claim Android
   * paints the same colour when it would actually paint a solid block.
   */
  private fun colour(name: String, tokens: TokenTable, dark: Boolean): String =
    tokens.color(name, dark)?.argb?.let { argb ->
      val a = (argb ushr 24) and 0xFF
      val r = (argb shr 16) and 0xFF
      val g = (argb shr 8) and 0xFF
      val b = argb and 0xFF
      if (a == 255) String.format("#%02X%02X%02X", r, g, b)
      else {
        // CSS round-trips 0.10 as 0.1, so match that rather than 0.10.
        val ratio = a / 255f
        val alpha = (Math.round(ratio * 100f) / 100f).toString()
        "rgba($r,$g,$b,$alpha)"
      }
    } ?: "unknown:$name"

  private fun fontOf(name: String, tokens: TokenTable): String {
    val font = tokens.font(name)
    // "size/weight/lineHeight", identical to the Web snapshot's format.
    return "${trim(font.size)}/${font.weight}/${trim(font.lineHeight)}"
  }

  private fun trim(value: Float): String = number(value).toString()

  /** Integers print without `.0`, matching the JS side's String(number). */
  private fun number(value: Float): Any =
    if (value == value.toInt().toFloat()) value.toInt() else value

  private fun sorted(source: JSONObject): JSONObject {
    val out = JSONObject()
    /*
     * `keys()` rather than `keySet()`: Android ships its own org.json, whose
     * JSONObject predates keySet(). Code that compiles against the JVM's
     * org.json fails here with "Unresolved reference: keySet" — a build error
     * that only appears once the Kotlin plugin is actually compiling.
     */
    val names = ArrayList<String>()
    val iterator = source.keys()
    while (iterator.hasNext()) names.add(iterator.next())
    for (key in names.sorted()) out.put(key, source.get(key))
    return out
  }
}
