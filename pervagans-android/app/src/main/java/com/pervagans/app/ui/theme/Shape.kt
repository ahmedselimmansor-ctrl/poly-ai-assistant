package com.pervagans.app.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Shapes
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * Aurora radii — small 8 / medium 12 / large 16, wired into MaterialTheme.shapes.
 * `PillShape` (999) and `ControlRadius` (9) cover the two off-ramp corner values
 * the web design system uses for pill buttons and dense controls.
 */
val PervagansShapes = Shapes(
    small = RoundedCornerShape(8.dp),
    medium = RoundedCornerShape(12.dp),
    large = RoundedCornerShape(16.dp),
)

/** Fully-rounded pill (web radius 999). */
val PillShape: Shape = RoundedCornerShape(999.dp)

/** Dense control corner radius (web radius 9). */
val ControlRadius: Dp = 9.dp
val ControlShape: Shape = RoundedCornerShape(ControlRadius)

/**
 * Elevation ramp mirroring the web shadow tokens. Values are the blur/spread the
 * `Modifier.shadow` elevation approximates for each tier.
 *  - sm  → web `--shadow-sm`  '0 10px 30px rgba(0,0,0,.18)'
 *  - md  → panel / popover depth
 *  - lg  → dialog / overlay depth
 */
data class PervagansElevation(
    val none: Dp = 0.dp,
    val sm: Dp = 10.dp,
    val md: Dp = 16.dp,
    val lg: Dp = 24.dp,
)

val PervagansElevationTokens = PervagansElevation()

/**
 * Reusable elevated-card treatment: a soft ambient drop shadow approximating the web
 * `--shadow-sm` ('0 10px 30px rgba(0,0,0,.18)') plus a 1px top hairline highlight so
 * the surface catches light along its upper edge. Apply BEFORE the background/clip
 * so the shadow renders behind the fill.
 */
fun Modifier.elevatedCard(
    shape: Shape = RoundedCornerShape(12.dp),
    elevation: Dp = PervagansElevationTokens.sm,
    highlight: Color = Color(0x1FFFFFFF), // white ~12% top hairline
): Modifier = composed {
    this
        .shadow(
            elevation = elevation,
            shape = shape,
            clip = false,
            ambientColor = Color(0x2E000000),   // ~18% black — matches --shadow-sm alpha
            spotColor = Color(0x2E000000),
        )
        // Top-only 1px highlight (web `inset 0 1px 0 rgba(255,255,255,..)`), inset to
        // clear the rounded corners — NOT a 4-side border.
        .drawWithContent {
            drawContent()
            val stroke = 1.dp.toPx()
            val inset = 12.dp.toPx().coerceAtMost(size.width / 2f)
            drawLine(
                color = highlight,
                start = Offset(inset, stroke / 2f),
                end = Offset(size.width - inset, stroke / 2f),
                strokeWidth = stroke,
            )
        }
}
