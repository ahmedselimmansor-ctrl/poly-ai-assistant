package com.pervagans.app.ui.components

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import com.pervagans.app.ui.theme.PervagansTheme

/**
 * The signature "Aurora" glow — soft indigo/violet/fuchsia radial blobs behind content.
 * Static (drawn once per layout, no per-frame animation) so it's smooth and battery-friendly.
 * Subtle in light mode. Drop it as the first child of a Box; real content on top.
 */
@Composable
fun AuroraBackdrop(modifier: Modifier = Modifier) {
    val intensity = if (PervagansTheme.extra.isDark) 1f else 0.55f
    Box(
        modifier
            .fillMaxSize()
            .drawBehind {
                fun blob(color: Color, cx: Float, cy: Float, r: Float, alpha: Float) {
                    drawRect(
                        brush = Brush.radialGradient(
                            colors = listOf(color.copy(alpha = alpha * intensity), Color.Transparent),
                            center = Offset(size.width * cx, size.height * cy),
                            radius = size.minDimension * r,
                        ),
                    )
                }
                blob(Color(0xFF818CF8), 0.16f, 0.10f, 1.00f, 0.22f)
                blob(Color(0xFFA78BFA), 0.90f, 0.24f, 0.85f, 0.17f)
                blob(Color(0xFFE07BEF), 0.72f, 0.86f, 0.95f, 0.11f)
                blob(Color(0xFF56C7E0), 0.10f, 0.82f, 0.70f, 0.07f)
            },
    )
}
