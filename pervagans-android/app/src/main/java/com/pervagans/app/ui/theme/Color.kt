package com.pervagans.app.ui.theme

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color

/**
 * Pervagans "Aurora" palette — dark-mode-first, deep indigo/violet surfaces with a
 * luminous indigo primary. Values mirror the web app's tokens.css exactly.
 */

// ---- Dark theme (default) ----
val DarkBg = Color(0xFF0B0A13)
val DarkBg2 = Color(0xFF07060F)
val DarkPanelSolid = Color(0xFF16131F)
val DarkSurface2 = Color(0xFF1E1A2C)
val DarkBorder = Color(0x1AFFFFFF)        // white 10%
val DarkBorderStrong = Color(0x2BFFFFFF)  // white 17%
val DarkInk = Color(0xFFF5F4FB)
val DarkInk2 = Color(0xFFCBC8DC)
val DarkMuted = Color(0xFF9C95B8)
val DarkMuted2 = Color(0xFF837E9E)   // wire into scheme (secondary muted ink)
val DarkScrim = Color(0x8C000000)    // rgba(0,0,0,.55)

// ---- Light theme ----
val LightBg = Color(0xFFFBFBFE)
val LightBg2 = Color(0xFFEDEEF8)
val LightPanelSolid = Color(0xFFFFFFFF)
val LightSurface2 = Color(0xFFF5F5FC)
val LightBorder = Color(0x1A181238)        // #181238 10%
val LightBorderStrong = Color(0x30181238)  // #181238 19%
val LightInk = Color(0xFF0E0C1A)
val LightInk2 = Color(0xFF38334D)
val LightMuted = Color(0xFF5F5978)
val LightScrim = Color(0x730F0E1E)         // #0F0E1E 45%

// ---- Accents ----
val PrimaryDark = Color(0xFF818CF8)   // luminous indigo — the primary accent (dark)
val PrimaryLight = Color(0xFF4F46E5)  // indigo-600 (light)
val Purple = Color(0xFFA78BFA)
val PurpleLight = Color(0xFF6D28D9)
val Indigo = Color(0xFF8B93FF)
val IndigoLight = Color(0xFF4338CA) // indigo-700 — distinct from the #4F46E5 light primary
val ErrorRose = Color(0xFFFB6F92)
val ErrorRoseLight = Color(0xFFC01A43)
val SuccessGreen = Color(0xFF56D39A)
val WarnYellow = Color(0xFFF0C674)
val Orange = Color(0xFFF4A672)
val Fuchsia = Color(0xFFE07BEF)
val OnAccentDark = Color(0xFF06121A)
val OnAccentLight = Color(0xFFFFFFFF)

// ---- Per-hue soft (12%) fill + line (34%) stroke derivatives ----
val PrimarySoft = PrimaryDark.copy(alpha = 0.12f)
val PrimaryLine = PrimaryDark.copy(alpha = 0.34f)
val PurpleSoft = Purple.copy(alpha = 0.12f)
val PurpleLine = Purple.copy(alpha = 0.34f)
val RoseSoft = ErrorRose.copy(alpha = 0.12f)
val RoseLine = ErrorRose.copy(alpha = 0.34f)
val SuccessSoft = SuccessGreen.copy(alpha = 0.12f)
val SuccessLine = SuccessGreen.copy(alpha = 0.34f)
val WarnSoft = WarnYellow.copy(alpha = 0.12f)
val WarnLine = WarnYellow.copy(alpha = 0.34f)
val OrangeSoft = Orange.copy(alpha = 0.12f)
val OrangeLine = Orange.copy(alpha = 0.34f)
val FuchsiaSoft = Fuchsia.copy(alpha = 0.12f)
val FuchsiaLine = Fuchsia.copy(alpha = 0.34f)

// ---- Per-provider brand hues (theme-independent, for the model picker) ----
val BrandAnthropic = Color(0xFFD97757)
val BrandDeepSeek = Color(0xFF4D6BFE)
val BrandGoogle = Color(0xFF9168C0)
val BrandAlibaba = Color(0xFF6F69F7)
val BrandZhipu = Color(0xFF0EA5E9)
val BrandOpenAI = PrimaryDark

/**
 * Signature brand gradient (New chat / send button / avatar sweep).
 * Pinned to a true 135deg corner-to-corner sweep: top-left → bottom-right
 * (Offset.Zero → Offset.Infinite resolves to the drawn size at paint time).
 */
val BrandGradientDark = Brush.linearGradient(
    0f to Color(0xFF818CF8),
    0.5f to Color(0xFF9A86FB),
    1f to Color(0xFFA78BFA),
    start = Offset(0f, 0f),
    end = Offset.Infinite,
)
val BrandGradientLight = Brush.linearGradient(
    0f to Color(0xFF4F46E5),
    0.5f to Color(0xFF7C6DF0),
    1f to Color(0xFF6D28D9),
    start = Offset(0f, 0f),
    end = Offset.Infinite,
)

// ---- Studio accent gradients (corner-to-corner diagonal sweeps) ----
/** Presentation studio — 135deg orange → rose. */
val PresentationGradient = Brush.linearGradient(
    0f to Color(0xFFF4A672),
    1f to Color(0xFFFB6F92),
    start = Offset(0f, 0f),
    end = Offset.Infinite,
)
