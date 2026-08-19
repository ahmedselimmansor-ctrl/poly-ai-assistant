package com.pervagans.app.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.intl.Locale

/** Design tokens that don't map onto the Material 3 ColorScheme. */
data class PervagansExtra(
    val bg2: Color,
    val panelSolid: Color,
    val surface2: Color,
    val border: Color,
    val borderStrong: Color,
    val ink2: Color,
    val muted: Color,
    val primary: Color,
    val purple: Color,
    val indigo: Color,
    val success: Color,
    val warn: Color,
    val brandGradient: Brush,
    val isDark: Boolean,
)

private val DarkExtra = PervagansExtra(
    bg2 = DarkBg2,
    panelSolid = DarkPanelSolid,
    surface2 = DarkSurface2,
    border = DarkBorder,
    borderStrong = DarkBorderStrong,
    ink2 = DarkInk2,
    muted = DarkMuted,
    primary = PrimaryDark,
    purple = Purple,
    indigo = Indigo,
    success = SuccessGreen,
    warn = WarnYellow,
    brandGradient = BrandGradientDark,
    isDark = true,
)

private val LightExtra = PervagansExtra(
    bg2 = LightBg2,
    panelSolid = LightPanelSolid,
    surface2 = LightSurface2,
    border = LightBorder,
    borderStrong = LightBorderStrong,
    ink2 = LightInk2,
    muted = LightMuted,
    primary = PrimaryLight,
    purple = PurpleLight,
    indigo = PrimaryLight,
    success = Color(0xFF157040),
    warn = Color(0xFF8A5D00),
    brandGradient = BrandGradientLight,
    isDark = false,
)

val LocalPervagansExtra = staticCompositionLocalOf { DarkExtra }

object PervagansTheme {
    val extra: PervagansExtra
        @Composable get() = LocalPervagansExtra.current

    /** Aurora 4pt spacing ramp — `PervagansTheme.spacing.sp4`. */
    val spacing: PervagansSpacing
        @Composable get() = LocalPervagansSpacing.current

    /** Elevation ramp tokens — `PervagansTheme.elevation.sm`. */
    val elevation: PervagansElevation
        get() = PervagansElevationTokens
}

private val DarkColors = darkColorScheme(
    primary = PrimaryDark,
    onPrimary = OnAccentDark,
    secondary = Purple,
    onSecondary = OnAccentDark,
    background = DarkBg,
    onBackground = DarkInk,
    surface = DarkPanelSolid,
    onSurface = DarkInk,
    surfaceVariant = DarkSurface2,
    onSurfaceVariant = DarkInk2,
    surfaceContainer = DarkSurface2,
    surfaceContainerHigh = DarkSurface2,
    outline = DarkBorderStrong,
    outlineVariant = DarkBorder,
    error = ErrorRose,
    onError = OnAccentDark,
    scrim = DarkScrim,
)

private val LightColors = lightColorScheme(
    primary = PrimaryLight,
    onPrimary = OnAccentLight,
    secondary = PurpleLight,
    onSecondary = OnAccentLight,
    background = LightBg,
    onBackground = LightInk,
    surface = LightPanelSolid,
    onSurface = LightInk,
    surfaceVariant = LightSurface2,
    onSurfaceVariant = LightInk2,
    surfaceContainer = LightSurface2,
    surfaceContainerHigh = LightSurface2,
    outline = LightBorderStrong,
    outlineVariant = LightBorder,
    error = ErrorRoseLight,
    onError = OnAccentLight,
    scrim = LightScrim,
)

@Composable
fun PervagansTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    // Arabic-first: pick the bundled Arabic families whenever the app runs in Arabic.
    // Compose cannot do this per glyph (see Type.kt), so it is a whole-ramp swap keyed
    // on the resolved locale rather than on layout direction — a user can force RTL for
    // testing without the app being in Arabic.
    val arabic = Locale.current.language == "ar"
    val typography = remember(arabic) { pervagansTypography(arabic) }

    CompositionLocalProvider(
        LocalPervagansExtra provides if (darkTheme) DarkExtra else LightExtra,
        LocalPervagansSpacing provides PervagansSpacingTokens,
    ) {
        MaterialTheme(
            colorScheme = if (darkTheme) DarkColors else LightColors,
            typography = typography,
            shapes = PervagansShapes,
            content = content,
        )
    }
}
