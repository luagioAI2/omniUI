package dev.omniui.render

import org.json.JSONArray
import org.json.JSONObject

/**
 * The semantic element tree, as received from the logic layer.
 *
 * This mirrors `packages/core/src/element.ts` one-for-one. It is deliberately a
 * closed set: unknown kinds are *rejected at parse time* rather than silently
 * skipped, so a renderer that drifts from the schema fails loudly instead of
 * rendering a blank box.
 *
 * Note what is absent: no x, no y, no resolved pixels. Those are the renderer's
 * job, and on Android that means density, font scale, RTL and safe areas are all
 * decided here rather than 5,000 km away in TypeScript.
 */
sealed class Node {
  abstract val key: String
  abstract val common: Base

  /** The wire name of this kind, identical to the schema's `kind` values. */
  abstract val kindName: String

  /** Order-preserving children, when the node has any. */
  open val children: List<Node> get() = emptyList()

  class Stack(override val key: String, override val common: Base, val axis: String, val spacing: String?,
    val mainAlignment: String?, val crossAlignment: String?, override val children: List<Node>) : Node() {
    override val kindName: String get() = "stack"
  }

  class Text(override val key: String, override val common: Base, val text: String, val textStyle: String?,
    val color: String?, val maxLines: Int?, val textAlignment: String?) : Node() {
    override val kindName: String get() = "text"
  }

  class Icon(override val key: String, override val common: Base, val icon: String, val size: String?,
    val color: String?, val stroke: String?) : Node() {
    override val kindName: String get() = "icon"
  }

  class Button(override val key: String, override val common: Base, val label: String?, val role: String?,
    val icon: String?, val textStyle: String?, val color: String?, override val children: List<Node>) : Node() {
    override val kindName: String get() = "button"
  }

  class Spacer(override val key: String, override val common: Base, val size: String?) : Node() {
    override val kindName: String get() = "spacer"
  }

  class Spinner(override val key: String, override val common: Base, val size: String?, val color: String?) : Node() {
    override val kindName: String get() = "spinner"
  }

  class Scroll(override val key: String, override val common: Base, val axis: String, val spacing: String?,
    val crossAlignment: String?, val edgeFade: Boolean, override val children: List<Node>) : Node() {
    override val kindName: String get() = "scroll"
  }

  class LazyList(override val key: String, override val common: Base, val rowCount: Int, val rows: List<Row>,
    val estimatedRowHeight: String?, val spacing: String?, val reveal: Int?) : Node() {
    override val kindName: String get() = "lazyList"
  }

  class Card(override val key: String, override val common: Base, val axis: String?, val spacing: String?,
    val mainAlignment: String?, val crossAlignment: String?, override val children: List<Node>) : Node() {
    override val kindName: String get() = "card"
  }

  class Overlay(override val key: String, override val common: Base, val overlayAlignment: String?,
    override val children: List<Node>) : Node() {
    override val kindName: String get() = "overlay"
  }

  class Divider(override val key: String, override val common: Base, val axis: String?, val color: String?,
    val thickness: String?) : Node() {
    override val kindName: String get() = "divider"
  }

  class Image(override val key: String, override val common: Base, val src: String, val fit: String?) : Node() {
    override val kindName: String get() = "image"
  }

  class TextField(override val key: String, override val common: Base, val value: String, val placeholder: String?,
    val secure: Boolean, val keyboard: String?, val textStyle: String?, val color: String?,
    val placeholderColor: String?, val changeAction: String?, val submitAction: String?) : Node() {
    override val kindName: String get() = "textField"
  }

  class Toggle(override val key: String, override val common: Base, val on: Boolean, val changeAction: String?,
    val trackColor: String?, val knobColor: String?) : Node() {
    override val kindName: String get() = "toggle"
  }

  class RichText(override val key: String, override val common: Base, val spans: List<Span>, val maxLines: Int?,
    val textAlignment: String?) : Node() {
    override val kindName: String get() = "richText"
  }

  class Native(override val key: String, override val common: Base, val view: String, val props: JSONObject?) : Node() {
    override val kindName: String get() = "native"
  }
}

/** Properties shared by every node. */
data class Base(
  val action: String? = null,
  val enabled: Boolean = true,
  val hidden: Boolean = false,
  val opacity: String? = null,
  val background: String? = null,
  val pressedBackground: String? = null,
  val radius: String? = null,
  val padding: EdgeInsets = EdgeInsets.NONE,
  val width: Lengths = Lengths.AUTO,
  val height: Lengths = Lengths.AUTO,
  val minHeight: Lengths = Lengths.AUTO,
  val grow: Boolean = false,
  val shrink: Boolean = false,
  val screenEdges: String? = null,
  val accessibilityLabel: String? = null,
  val hitSize: String? = null,
  val shadow: String? = null,
)

data class EdgeInsets(val top: String?, val leading: String?, val bottom: String?, val trailing: String?) {
  companion object {
    val NONE = EdgeInsets(null, null, null, null)
  }
}

/**
 * A dimension that may be a token name (`size-hero`) or a raw number.
 *
 * Raw numbers stay numbers so the renderer can tell "the page meant 12 units"
 * from "the page meant the size-control token"; the former is a literal the
 * framework tolerates, the latter is the encouraged form.
 */
data class Lengths(val token: String?, val raw: Float?) {
  val isSet: Boolean get() = token != null || raw != null

  companion object {
    val AUTO = Lengths(null, null)

    fun of(value: Any?): Lengths = when (value) {
      null, JSONObject.NULL -> AUTO
      is Number -> Lengths(null, value.toFloat())
      is String -> Lengths(value, null)
      else -> AUTO
    }
  }
}

data class Row(val index: Int, val element: Node)

data class Span(val text: String, val textStyle: String?, val color: String?)

/** A full frame plus the page-level facts the platform needs to present it. */
data class Frame(
  val root: Node,
  val page: String,
  val depth: Int,
  val pageChanged: Boolean,
  val title: String?,
  val appearance: String?,
  val backGesture: Boolean,
  val topFill: String?,
  val bottomFill: String?,
  val keyboardAvoidance: String?,
)

object FrameParser {
  /** Thrown when the logic layer sends something the renderer cannot paint. */
  class MalformedFrame(message: String) : RuntimeException(message)

  fun parseCommit(json: String): Frame {
    val commit = JSONObject(json)
    val frame = commit.optJSONObject("frame") ?: throw MalformedFrame("commit has no frame")
    return Frame(
      root = parseNode(frame.optJSONObject("root") ?: throw MalformedFrame("frame has no root")),
      page = commit.optString("page", ""),
      depth = commit.optInt("depth", 1),
      pageChanged = commit.optBoolean("pageChanged", false),
      title = frame.optNullableString("title"),
      appearance = frame.optNullableString("appearance"),
      backGesture = frame.optBoolean("backGesture", true),
      topFill = frame.optNullableString("topFill"),
      bottomFill = frame.optNullableString("bottomFill"),
      keyboardAvoidance = frame.optNullableString("keyboardAvoidance"),
    )
  }

  fun parseNode(json: JSONObject): Node {
    val kind = json.optString("kind", "")
    val key = json.optString("key", "")
    if (key.isEmpty()) throw MalformedFrame("node of kind \"$kind\" has no key")
    val base = parseBase(json)
    return when (kind) {
      "stack" -> Node.Stack(
        key, base, json.optString("axis", "vertical"), json.optNullableString("spacing"),
        json.optNullableString("mainAlignment"), json.optNullableString("crossAlignment"),
        nodes(json.optJSONArray("children")),
      )
      "text" -> Node.Text(
        key, base, text(json.opt("text")), json.optNullableString("textStyle"),
        json.optNullableString("color"), json.optNullableInt("maxLines"),
        json.optNullableString("textAlignment"),
      )
      "icon" -> Node.Icon(
        key, base, json.optString("icon", ""), json.optNullableString("size"),
        json.optNullableString("color"), json.optNullableString("stroke"),
      )
      "button" -> Node.Button(
        key, base, json.optNullableText("label"), json.optNullableString("role"),
        json.optNullableString("icon"), json.optNullableString("textStyle"),
        json.optNullableString("color"), nodes(json.optJSONArray("children")),
      )
      "spacer" -> Node.Spacer(key, base, json.optNullableString("size"))
      "spinner" -> Node.Spinner(
        key, base, json.optNullableString("size"), json.optNullableString("color"),
      )
      "scroll" -> Node.Scroll(
        key, base, json.optString("axis", "vertical"), json.optNullableString("spacing"),
        json.optNullableString("crossAlignment"), json.optBoolean("edgeFade", false),
        nodes(json.optJSONArray("children")),
      )
      "lazyList" -> Node.LazyList(
        key, base, json.optInt("rowCount", 0), rows(json.optJSONArray("rows")),
        json.optNullableString("estimatedRowHeight"), json.optNullableString("spacing"),
        json.optNullableInt("reveal"),
      )
      "card" -> Node.Card(
        key, base, json.optNullableString("axis"), json.optNullableString("spacing"),
        json.optNullableString("mainAlignment"), json.optNullableString("crossAlignment"),
        nodes(json.optJSONArray("children")),
      )
      "overlay" -> Node.Overlay(
        key, base, json.optNullableString("overlayAlignment"), nodes(json.optJSONArray("children")),
      )
      "divider" -> Node.Divider(
        key, base, json.optNullableString("axis"), json.optNullableString("color"),
        json.optNullableString("thickness"),
      )
      "image" -> Node.Image(key, base, json.optString("src", ""), json.optNullableString("fit"))
      "textField" -> Node.TextField(
        key, base, json.optString("value", ""), json.optNullableText("placeholder"),
        json.optBoolean("secure", false), json.optNullableString("keyboard"),
        json.optNullableString("textStyle"), json.optNullableString("color"),
        json.optNullableString("placeholderColor"), json.optNullableString("changeAction"),
        json.optNullableString("submitAction"),
      )
      "toggle" -> Node.Toggle(
        key, base, json.optBoolean("on", false), json.optNullableString("changeAction"),
        json.optNullableString("trackColor"), json.optNullableString("knobColor"),
      )
      "richText" -> Node.RichText(
        key, base, spans(json.optJSONArray("spans")), json.optNullableInt("maxLines"),
        json.optNullableString("textAlignment"),
      )
      "native" -> Node.Native(
        key, base, json.optString("view", ""), json.optJSONObject("props"),
      )
      else -> throw MalformedFrame("unknown element kind \"$kind\" (key \"$key\")")
    }
  }

  private fun parseBase(json: JSONObject): Base = Base(
    action = json.optNullableString("action"),
    enabled = json.optBoolean("enabled", true),
    hidden = json.optBoolean("hidden", false),
    opacity = json.optNullableString("opacity"),
    background = json.optNullableString("background"),
    pressedBackground = json.optNullableString("pressedBackground"),
    radius = json.optNullableString("radius"),
    padding = json.optJSONObject("padding")?.let {
      EdgeInsets(
        it.optNullableString("top"), it.optNullableString("leading"),
        it.optNullableString("bottom"), it.optNullableString("trailing"),
      )
    } ?: EdgeInsets.NONE,
    width = Lengths.of(json.opt("width")),
    height = Lengths.of(json.opt("height")),
    minHeight = Lengths.of(json.opt("minHeight")),
    grow = json.optBoolean("grow", false),
    shrink = json.optBoolean("shrink", false),
    screenEdges = json.optNullableString("screenEdges"),
    accessibilityLabel = json.optNullableText("accessibilityLabel"),
    hitSize = json.optNullableString("hitSize"),
    shadow = json.optNullableString("shadow"),
  )

  private fun nodes(array: JSONArray?): List<Node> {
    if (array == null) return emptyList()
    val out = ArrayList<Node>(array.length())
    for (index in 0 until array.length()) {
      val child = array.optJSONObject(index) ?: continue
      out += parseNode(child)
    }
    return out
  }

  private fun rows(array: JSONArray?): List<Row> {
    if (array == null) return emptyList()
    val out = ArrayList<Row>(array.length())
    for (index in 0 until array.length()) {
      val row = array.optJSONObject(index) ?: continue
      val element = row.optJSONObject("element") ?: continue
      out += Row(row.optInt("index", index), parseNode(element))
    }
    return out
  }

  private fun spans(array: JSONArray?): List<Span> {
    if (array == null) return emptyList()
    val out = ArrayList<Span>(array.length())
    for (index in 0 until array.length()) {
      val span = array.optJSONObject(index) ?: continue
      out += Span(
        span.optString("text", ""),
        span.optNullableString("textStyle"),
        span.optNullableString("color"),
      )
    }
    return out
  }

  /** Text may be a plain string or `{key, args}` for localisation. */
  private fun text(value: Any?): String = when (value) {
    null, JSONObject.NULL -> ""
    is JSONObject -> value.optString("key", "")
    else -> value.toString()
  }
}

internal fun JSONObject.optNullableString(name: String): String? {
  if (!has(name) || isNull(name)) return null
  return optString(name).ifEmpty { null }
}

internal fun JSONObject.optNullableText(name: String): String? {
  if (!has(name) || isNull(name)) return null
  val value = opt(name)
  return when (value) {
    is JSONObject -> value.optString("key", "").ifEmpty { null }
    null, JSONObject.NULL -> null
    else -> value.toString().ifEmpty { null }
  }
}

internal fun JSONObject.optNullableInt(name: String): Int? {
  if (!has(name) || isNull(name)) return null
  return optInt(name)
}
