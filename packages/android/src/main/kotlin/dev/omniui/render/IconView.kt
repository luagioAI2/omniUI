package dev.omniui.render

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.view.View
import androidx.core.graphics.PathParser

/**
 * Draws one 24x24 stroke icon, scaled to the requested box.
 *
 * The path strings come from [IconSet], which is generated from the same table
 * the Web renderer uses, so a missing icon cannot exist on one platform and not
 * another. An unknown name draws nothing and reports once — better an empty box
 * than a wrong glyph that looks deliberate.
 */
class IconView(context: Context) : View(context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeCap = Paint.Cap.ROUND
    strokeJoin = Paint.Join.ROUND
  }

  private val paths = ArrayList<Path>(4)
  private val bounds = RectF()
  private var strokeUnits = 2f
  private var defaultSizePx = (24 * resources.displayMetrics.density).toInt()

  /** Returns false when the icon name is not in the shared set. */
  fun setIcon(name: String): Boolean {
    val source = IconSet.paths[name]
    paths.clear()
    if (source != null) {
      for (data in source) paths.add(PathParser.createPathFromPathData(data))
    }
    invalidate()
    return source != null
  }

  fun setColor(argb: Int) {
    paint.color = argb
    invalidate()
  }

  /** Stroke width in 24-unit authoring space, so weight scales with the box. */
  fun setStrokeUnits(units: Float) {
    strokeUnits = units
    invalidate()
  }

  fun setDefaultSizePx(px: Int) {
    defaultSizePx = px
    requestLayout()
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    // Honour the requested size, but never collapse to zero when the parent
    // hands us UNSPECIFIED — an icon with no size would be invisible.
    val width = resolveSize(defaultSizePx, widthMeasureSpec)
    val height = resolveSize(defaultSizePx, heightMeasureSpec)
    setMeasuredDimension(width, height)
  }

  override fun onDraw(canvas: Canvas) {
    if (paths.isEmpty()) return
    val box = minOf(width, height).toFloat()
    if (box <= 0f) return
    val scale = box / 24f
    canvas.save()
    canvas.scale(scale, scale)
    paint.strokeWidth = strokeUnits
    for (path in paths) {
      path.computeBounds(bounds, true)
      canvas.drawPath(path, paint)
    }
    canvas.restore()
  }
}
