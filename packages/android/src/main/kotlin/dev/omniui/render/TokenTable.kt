package dev.omniui.render

import org.json.JSONObject

/**
 * The resolved design-token table.
 *
 * The JavaScript side ships this once at boot (see `examples/mall/src/android.ts`)
 * so the render loop never parses token JSON per frame. Everything here is a
 * lookup; unknown names return `null` and are recorded in [warnings] rather than
 * silently rendering black — a missing token is a bug worth seeing.
 *
 * Values are in logical units (dp / sp). The renderer multiplies by density at
 * the point of use, so one token table serves every screen.
 */
class TokenTable private constructor(
  private val colors: Map<String, Pair<ColorValue?, ColorValue?>>,
  private val spaces: Map<String, Float>,
  private val sizes: Map<String, Float>,
  private val radii: Map<String, Float>,
  private val fonts: Map<String, FontStyle>,
  private val strokes: Map<String, Float>,
  private val opacities: Map<String, Float>,
  private val shadows: Map<String, String>,
) {
  val warnings = mutableListOf<String>()
  private val seen = mutableSetOf<String>()

  private fun warn(message: String) {
    if (seen.add(message)) warnings += message
  }

  fun color(name: String?, dark: Boolean): ColorValue? {
    if (name == null) return null
    val entry = colors[name]
    if (entry == null) {
      warn("unknown colour token \"$name\"")
      return null
    }
    return if (dark) entry.second else entry.first
  }

  /** Colours need a fallback far more often than lengths do. */
  fun colorOr(name: String?, dark: Boolean, fallback: String): ColorValue? =
    color(name, dark) ?: color(fallback, dark)

  fun length(name: String?, fallback: Float = 0f): Float {
    if (name == null) return fallback
    name.toFloatOrNull()?.let { return it }
    spaces[name]?.let { return it }
    sizes[name]?.let { return it }
    radii[name]?.let { return it }
    strokes[name]?.let { return it }
    warn("unknown length token \"$name\"")
    return fallback
  }

  fun lengthOrNull(name: String?): Float? {
    if (name == null) return null
    name.toFloatOrNull()?.let { return it }
    return spaces[name] ?: sizes[name] ?: radii[name] ?: strokes[name]
  }

  fun radius(name: String?): Float? {
    if (name == null) return null
    return radii[name] ?: run {
      warn("unknown radius token \"$name\"")
      null
    }
  }

  fun font(name: String?): FontStyle {
    if (name == null) return FontStyle.DEFAULT
    return fonts[name] ?: run {
      warn("unknown font token \"$name\"")
      FontStyle.DEFAULT
    }
  }

  fun opacity(name: String?): Float {
    if (name == null) return 1f
    return opacities[name] ?: run {
      warn("unknown opacity token \"$name\"")
      1f
    }
  }

  fun shadow(name: String?): String? {
    if (name == null) return null
    return shadows[name] ?: run {
      warn("unknown shadow token \"$name\"")
      null
    }
  }

  fun isEmpty(): Boolean = colors.isEmpty() && spaces.isEmpty() && sizes.isEmpty()

  companion object {
    val EMPTY = TokenTable(
      emptyMap(), emptyMap(), emptyMap(), emptyMap(), emptyMap(), emptyMap(), emptyMap(), emptyMap(),
    )

    fun fromJson(json: String): TokenTable = fromJson(JSONObject(json))

    fun fromJson(root: JSONObject): TokenTable {
      val colors = LinkedHashMap<String, Pair<ColorValue?, ColorValue?>>()
      root.optJSONObject("color")?.let { table ->
        for (name in table.keys()) {
          val pair = table.optJSONObject(name) ?: continue
          colors[name] = ColorParser.parse(pair.optString("light")) to
            ColorParser.parse(pair.optString("dark"))
        }
      }

      fun numbers(key: String): Map<String, Float> {
        val out = LinkedHashMap<String, Float>()
        root.optJSONObject(key)?.let { table ->
          for (name in table.keys()) out[name] = table.optDouble(name, 0.0).toFloat()
        }
        return out
      }

      val fonts = LinkedHashMap<String, FontStyle>()
      root.optJSONObject("font")?.let { table ->
        for (name in table.keys()) {
          val entry = table.optJSONObject(name) ?: continue
          fonts[name] = FontStyle(
            size = entry.optDouble("size", 15.0).toFloat(),
            weight = entry.optInt("weight", 400),
            lineHeight = entry.optDouble("lineHeight", 20.0).toFloat(),
            tracking = entry.optDouble("tracking", 0.0).toFloat(),
            mono = entry.optBoolean("mono", false),
          )
        }
      }

      val shadows = LinkedHashMap<String, String>()
      root.optJSONObject("shadow")?.let { table ->
        for (name in table.keys()) shadows[name] = table.optString(name)
      }

      return TokenTable(
        colors = colors,
        spaces = numbers("space"),
        sizes = numbers("size"),
        radii = numbers("radius"),
        fonts = fonts,
        strokes = numbers("stroke"),
        opacities = numbers("opacity"),
        shadows = shadows,
      )
    }
  }
}

/** A font style in logical units. `weight` is a CSS number (400, 600, 700…). */
data class FontStyle(
  val size: Float,
  val weight: Int,
  val lineHeight: Float,
  val tracking: Float,
  val mono: Boolean,
) {
  companion object {
    val DEFAULT = FontStyle(size = 15f, weight = 400, lineHeight = 20f, tracking = 0f, mono = false)
  }
}
