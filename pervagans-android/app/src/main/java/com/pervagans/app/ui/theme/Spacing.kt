package com.pervagans.app.ui.theme

import androidx.compose.runtime.Composable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * Aurora 4pt spacing ramp — the single source of truth for gaps, paddings and insets.
 * Mirrors the web spacing scale (4/8/12/16/20/24/32/48/64). Prefer these tokens over
 * raw `.dp` literals so the whole app snaps to the grid.
 */
data class PervagansSpacing(
    val sp1: Dp = 4.dp,
    val sp2: Dp = 8.dp,
    val sp3: Dp = 12.dp,
    val sp4: Dp = 16.dp,
    val sp5: Dp = 20.dp,
    val sp6: Dp = 24.dp,
    val sp7: Dp = 32.dp,
    val sp8: Dp = 48.dp,
    val sp9: Dp = 64.dp,
)

val LocalPervagansSpacing = staticCompositionLocalOf { PervagansSpacing() }

/** Access via `PervagansTheme.spacing.sp4`. */
val PervagansSpacingTokens = PervagansSpacing()
