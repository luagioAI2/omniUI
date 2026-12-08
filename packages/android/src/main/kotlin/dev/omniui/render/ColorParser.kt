package dev.omniui.render

/**
 * A parsed CSS-ish colour: `#rgb`, `#rrggbb`, `#aarrggbb`, `rgb()`, `rgba()`.
 *
 * Colours arrive from the token table as strings because that is the format the
 * theme authored them in, and theme authors think in CSS. Keeping the parse in
 * one place means a bad value degrades to `null` (and the node renders with no
 * fill) instead of throwing inside the render pass.
 */
class ColorValue(val argb: Int) {
  override fun equals(other: Any?): Boolean = other is ColorValue && other.argb == argb
  override fun hashCode(): Int = argb
  override fun toString(): String = "#%08X".format(argb)
}

object ColorParser {
  fun parse(input: String?): ColorValue? {
    val text = input?.trim() ?: return null
    if (text.isEmpty()) return null

    return when {
      text.startsWith("#") -> parseHex(text)
      text.startsWith("rgba(", ignoreCase = true) -> parseRgba(text)
      text.startsWith("rgb(", ignoreCase = true) -> parseRgba(text)
      else -> null
    }
  }

  private fun parseHex(text: String): ColorValue? {
    val body = text.substring(1)
    return when (body.length) {
      3 -> {
        val r = body[0].digit() ?: return null
        val g = body[1].digit() ?: return null
        val b = body[2].digit() ?: return null
        ColorValue(opaque(r * 17, g * 17, b * 17))
      }
      4 -> {
        val a = body[0].digit() ?: return null
        val r = body[1].digit() ?: return null
        val g = body[2].digit() ?: return null
        val b = body[3].digit() ?: return null
        ColorValue(pack(a * 17, r * 17, g * 17, b * 17))
      }
      6 -> {
        val value = body.toLongOrNull(16) ?: return null
        ColorValue(opaque(
          ((value shr 16) and 0xFF).toInt(),
          ((value shr 8) and 0xFF).toInt(),
          (value and 0xFF).toInt(),
        ))
      }
      8 -> {
        // CSS #rrggbbaa: alpha last. Android's int layout is ARGB, so reorder.
        val value = body.toLongOrNull(16) ?: return null
        val r = ((value shr 24) and 0xFF).toInt()
        val g = ((value shr 16) and 0xFF).toInt()
        val b = ((value shr 8) and 0xFF).toInt()
        val a = (value and 0xFF).toInt()
        ColorValue(pack(a, r, g, b))
      }
      else -> null
    }
  }

  /** `rgb(79, 93, 255)` / `rgba(8, 10, 24, 0.42)`, percentages rejected on purpose. */
  private fun parseRgba(text: String): ColorValue? {
    val open = text.indexOf('(')
    val close = text.lastIndexOf(')')
    if (open < 0 || close <= open) return null
    val parts = text.substring(open + 1, close).split(',').map { it.trim() }
    if (parts.size != 3 && parts.size != 4) return null

    val r = channel(parts[0]) ?: return null
    val g = channel(parts[1]) ?: return null
    val b = channel(parts[2]) ?: return null
    val a = if (parts.size == 4) alpha(parts[3]) ?: return null else 255
    return ColorValue(pack(a, r, g, b))
  }

  private fun channel(raw: String): Int? {
    val value = raw.removeSuffix("%")
    val number = value.toFloatOrNull() ?: return null
    val scaled = if (raw.endsWith("%")) number / 100f * 255f else number
    return scaled.coerceIn(0f, 255f).toInt()
  }

  private fun alpha(raw: String): Int? {
    val number = raw.removeSuffix("%").toFloatOrNull() ?: return null
    val unit = if (raw.endsWith("%")) number / 100f else number
    return (unit.coerceIn(0f, 1f) * 255f).toInt()
  }

  private fun Char.digit(): Int? = when (this) {
    in '0'..'9' -> this - '0'
    in 'a'..'f' -> this - 'a' + 10
    in 'A'..'F' -> this - 'A' + 10
    else -> null
  }

  private fun opaque(r: Int, g: Int, b: Int): Int = pack(255, r, g, b)

  private fun pack(a: Int, r: Int, g: Int, b: Int): Int =
    (a shl 24) or (r shl 16) or (g shl 8) or b
}
