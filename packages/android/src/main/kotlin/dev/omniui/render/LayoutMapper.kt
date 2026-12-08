package dev.omniui.render

import android.content.Context
import android.graphics.Color
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout

/**
 * Turns the six layout fields into Android layout params.
 *
 * The whole framework rests on this being possible: `axis`, `spacing`, `padding`,
 * `mainAlignment`, `crossAlignment` and `grow` are the intersection of what
 * flexbox, LinearLayout, UIStackView and ArkUI Flex all already do. So there is
 * one renderer per platform and no fifth layout engine anywhere.
 *
 * Mapping decisions worth knowing about:
 *
 *  - `spacing` becomes margins rather than a `Space` view, because a spacer view
 *    would show up in the accessibility tree as an empty node.
 *  - `mainAlignment: 'between'` has no LinearLayout equivalent; it is applied
 *    after the container is measured (see [applyBetween]).
 *  - `grow` maps to `weight = 1` on the main axis. `shrink` maps to `weight = 0`
 *    plus zero minimum size, which is the closest LinearLayout can express.
 *  - Cross-axis alignment becomes the container's `gravity`, which is why
 *    children do not each carry their own alignment.
 */
class LayoutMapper(private val context: Context) {

  fun dp(value: Float): Int =
    TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, context.resources.displayMetrics).toInt()

  fun sp(value: Float): Float =
    TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, value, context.resources.displayMetrics)

  fun density(): Float = context.resources.displayMetrics.density

  /** Show a stack as a LinearLayout with the intent's spacing and alignment. */
  fun stackParams(node: Node.Stack, tokens: TokenTable, rtl: Boolean): LinearLayout.LayoutParams {
    val horizontal = node.axis == "horizontal"
    val params = LinearLayout.LayoutParams(
      if (horizontal) LinearLayout.LayoutParams.WRAP_CONTENT else LinearLayout.LayoutParams.MATCH_PARENT,
      if (horizontal) LinearLayout.LayoutParams.MATCH_PARENT else LinearLayout.LayoutParams.WRAP_CONTENT,
    )
    params.weight = if (node.common.grow) 1f else 0f
    val gap = node.spacing?.let { dp(tokens.length(it)) } ?: 0
    // Margins rather than a spacer child: an empty View would be a phantom node
    // for TalkBack, and it would also inflate the child count we measure against.
    params.setMargins(if (horizontal && !rtl) gap else 0, if (horizontal) 0 else gap, 0, 0)
    return params
  }

  /**
   * Container gravity for a stack.
   *
   * Gravity's constants are shared between axes: `CENTER` means centred on both,
   * while `END`, `TOP` and `BOTTOM` are axis-specific. LinearLayout reads the two
   * axes according to its orientation, so main-axis and cross-axis constants can
   * simply be OR'd together.
   */
  fun stackGravity(node: Node.Stack): Int {
    val horizontal = node.axis == "horizontal"
    val mainAxis = when (node.mainAlignment) {
      "center" -> Gravity.CENTER
      "end" -> if (horizontal) Gravity.END else Gravity.BOTTOM
      "between" -> 0 // applied in applyBetween, not by gravity
      else -> if (horizontal) Gravity.START else Gravity.TOP
    }
    val crossAxis = when (node.crossAlignment) {
      "start" -> if (horizontal) Gravity.TOP else Gravity.START
      "center" -> Gravity.CENTER
      "end" -> if (horizontal) Gravity.BOTTOM else Gravity.END
      else -> 0 // stretch: each child matches the cross axis instead
    }
    return mainAxis or crossAxis
  }

  /**
   * `mainAlignment: 'between'` needs the leftover space distributed as gaps.
   *
   * LinearLayout has no `justify-content`, so after the first measure pass we
   * find the trailing slack and push it into the margins. Done once per frame,
   * on a container that already knows its own width.
   */
  fun applyBetween(container: LinearLayout, axisHorizontal: Boolean, rtl: Boolean) {
    val count = container.childCount
    if (count < 2) return
    val used = (0 until count).sumOf { index ->
      val child = container.getChildAt(index)
      val params = child.layoutParams as LinearLayout.LayoutParams
      (if (axisHorizontal) child.measuredWidth + params.leftMargin + params.rightMargin
      else child.measuredHeight + params.topMargin + params.bottomMargin)
    }
    val available = if (axisHorizontal) container.width - container.paddingLeft - container.paddingRight
    else container.height - container.paddingTop - container.paddingBottom
    val slack = available - used
    if (slack <= 0) return
    val gap = slack / (count - 1)
    for (index in 0 until count - 1) {
      val child = container.getChildAt(index)
      val params = child.layoutParams as LinearLayout.LayoutParams
      if (axisHorizontal) {
        if (rtl) params.leftMargin += gap else params.rightMargin += gap
      } else {
        params.bottomMargin += gap
      }
      child.layoutParams = params
    }
  }

  /** Cross-axis stretch: a child that was not given a size fills the cross axis. */
  fun stretchCross(size: Lengths, axisHorizontal: Boolean): Int {
    if (size.isSet) return 0 // caller resolves it
    return if (axisHorizontal) ViewGroup.LayoutParams.MATCH_PARENT else ViewGroup.LayoutParams.MATCH_PARENT
  }

  fun applyPadding(view: View, padding: EdgeInsets, tokens: TokenTable) {
    view.setPadding(
      padding.leading?.let { dp(tokens.length(it)) } ?: 0,
      padding.top?.let { dp(tokens.length(it)) } ?: 0,
      padding.trailing?.let { dp(tokens.length(it)) } ?: 0,
      padding.bottom?.let { dp(tokens.length(it)) } ?: 0,
    )
  }

  fun applyExplicitSize(view: View, base: Base, tokens: TokenTable): Boolean {
    var applied = false
    val params = view.layoutParams ?: return false
    tokens.lengthOrNull(base.width.token)?.let {
      params.width = if (base.width.raw != null) dp(base.width.raw) else dp(it)
      applied = true
    } ?: base.width.raw?.let {
      params.width = dp(it)
      applied = true
    }
    tokens.lengthOrNull(base.height.token)?.let {
      params.height = if (base.height.raw != null) dp(base.height.raw) else dp(it)
      applied = true
    } ?: base.height.raw?.let {
      params.height = dp(it)
      applied = true
    }
    if (applied) view.layoutParams = params
    return applied
  }

  fun minimumTouchTarget(tokens: TokenTable): Int = dp(tokens.length("size-control", 44f))
}

/** Where a divider's hairline sits relative to the node it belongs to. */
enum class DividerAxis { HORIZONTAL, VERTICAL }

fun axisOf(value: String?): DividerAxis =
  if (value == "vertical") DividerAxis.VERTICAL else DividerAxis.HORIZONTAL

/** A colour blended over white at the token's alpha, for shadow fallbacks. */
fun colorOrTransparent(value: ColorValue?): Int = value?.argb ?: Color.TRANSPARENT
