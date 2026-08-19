@file:OptIn(ExperimentalTextApi::class)

package com.pervagans.app.ui.theme

import androidx.compose.material3.Typography
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.pervagans.app.R

// ── Web font trio (Aurora spec) ─────────────────────────────────────────────
// Latin UI sans = Geist, Latin display = Instrument Serif, mono/code = JetBrains Mono.
// Arabic sans = IBM Plex Sans Arabic, Arabic display = Amiri.

// Geist — variable font. We map each weight to a variation instance via the
// FontVariation API (API 26+; on 24/25 it degrades to the file's default weight).
private fun geistWeight(weight: FontWeight) = Font(
    R.font.geist_variable,
    weight,
    variationSettings = FontVariation.Settings(FontVariation.weight(weight.weight)),
)

// (1) Geist — the Latin UI 'Sans' family.
val Geist = FontFamily(
    geistWeight(FontWeight.Light),      // 300
    geistWeight(FontWeight.Normal),     // 400
    geistWeight(FontWeight.Medium),     // 500
    geistWeight(FontWeight.SemiBold),   // 600
    geistWeight(FontWeight.Bold),       // 700
    geistWeight(FontWeight.ExtraBold),  // 800
)

// (2) Instrument Serif — the Latin display family (replaces the old
// IBM-Plex-as-serif mistake).
val DisplaySerif = FontFamily(
    Font(R.font.instrumentserif_regular, FontWeight.Normal),
    Font(R.font.instrumentserif_italic, FontWeight.Normal, FontStyle.Italic),
)

// (3) JetBrains Mono — variable font for mono/code.
val Mono = FontFamily(
    Font(
        R.font.jetbrainsmono_variable,
        FontWeight.Normal,
        variationSettings = FontVariation.Settings(FontVariation.weight(FontWeight.Normal.weight)),
    ),
    Font(
        R.font.jetbrainsmono_variable,
        FontWeight.Medium,
        variationSettings = FontVariation.Settings(FontVariation.weight(FontWeight.Medium.weight)),
    ),
    Font(
        R.font.jetbrainsmono_variable,
        FontWeight.Bold,
        variationSettings = FontVariation.Settings(FontVariation.weight(FontWeight.Bold.weight)),
    ),
)

// (4) IBM Plex Sans Arabic — the Arabic UI sans family.
val PlexArabic = FontFamily(
    Font(R.font.ibmplexsansarabic_regular, FontWeight.Normal),
    Font(R.font.ibmplexsansarabic_medium, FontWeight.Medium),
    Font(R.font.ibmplexsansarabic_semibold, FontWeight.SemiBold),
    Font(R.font.ibmplexsansarabic_bold, FontWeight.Bold),
)

// (5) Amiri — the Arabic display family.
val ArabicSerif = FontFamily(
    Font(R.font.amiri_regular, FontWeight.Normal),
    Font(R.font.amiri_bold, FontWeight.Bold),
)

// ── Script selection ────────────────────────────────────────────────────────
// Compose has NO per-glyph font fallback. A FontFamily(fontA, fontB) is a
// FontListFontFamily, and the resolver picks exactly ONE of its faces by
// weight/style match and draws the whole run with it — androidx.compose.ui:ui-text
// 1.7.5 never constructs a Typeface.CustomFallbackBuilder chain (grepped the
// shipped classes.jar: zero references). So listing an Arabic face alongside Geist
// buys nothing; Arabic simply drops to whatever Arabic face the platform picks,
// because Geist has no Arabic at all (measured on the bundled TTF: 0 of the 256
// codepoints in U+0600–U+06FF).
//
// Rejected: per-run script detection with AnnotatedString spans. It is the only way
// to mix two families inside one string, but it means every Text() in the app has to
// route through a helper, and a run boundary between Geist and Plex Arabic in the
// middle of a sentence gives mismatched x-height and baseline.
//
// Chosen: swap the whole family set on the active locale. This is what makes MIXED
// strings work, because both bundled Arabic families carry a full Latin set —
// measured on the bundled TTFs' cmaps: IBM Plex Sans Arabic 52/52 of A–Z a–z, 10/10 digits,
// 252/256 of U+0600–U+06FF; Amiri 52/52, 10/10, 255/256. So "Claude Opus 5" or "$20" inside
// Arabic prose is drawn by the same face, at one set of metrics, with no hop to a
// second typeface — the case a fallback chain handles worst.
private val LatinSans = Geist
private val LatinDisplay = DisplaySerif

/**
 * The type ramp, resolved for the running locale. [arabic] selects IBM Plex Sans
 * Arabic + Amiri over Geist + Instrument Serif; sizes and weights are identical so
 * nothing reflows. [PervagansTheme] picks the argument — call sites take the theme's.
 */
fun pervagansTypography(arabic: Boolean): Typography {
    val sans = if (arabic) PlexArabic else LatinSans
    val display = if (arabic) ArabicSerif else LatinDisplay
    return Typography(
        displayLarge = TextStyle(fontFamily = display, fontWeight = FontWeight.Normal, fontSize = 40.sp, lineHeight = 44.sp, letterSpacing = (-0.5).sp),
        displayMedium = TextStyle(fontFamily = display, fontWeight = FontWeight.Normal, fontSize = 32.sp, lineHeight = 38.sp, letterSpacing = (-0.5).sp),
        displaySmall = TextStyle(fontFamily = display, fontWeight = FontWeight.Normal, fontSize = 26.sp, lineHeight = 32.sp, letterSpacing = (-0.5).sp),
        headlineMedium = TextStyle(fontFamily = sans, fontWeight = FontWeight.SemiBold, fontSize = 22.sp, lineHeight = 28.sp),
        headlineSmall = TextStyle(fontFamily = sans, fontWeight = FontWeight.SemiBold, fontSize = 19.sp, lineHeight = 25.sp),
        titleLarge = TextStyle(fontFamily = sans, fontWeight = FontWeight.SemiBold, fontSize = 18.sp, lineHeight = 24.sp),
        titleMedium = TextStyle(fontFamily = sans, fontWeight = FontWeight.Medium, fontSize = 15.sp, lineHeight = 21.sp),
        titleSmall = TextStyle(fontFamily = sans, fontWeight = FontWeight.Medium, fontSize = 13.sp, lineHeight = 18.sp),
        bodyLarge = TextStyle(fontFamily = sans, fontWeight = FontWeight.Normal, fontSize = 16.sp, lineHeight = 25.sp),
        bodyMedium = TextStyle(fontFamily = sans, fontWeight = FontWeight.Normal, fontSize = 15.sp, lineHeight = 24.sp),
        bodySmall = TextStyle(fontFamily = sans, fontWeight = FontWeight.Normal, fontSize = 13.sp, lineHeight = 18.sp),
        labelLarge = TextStyle(fontFamily = sans, fontWeight = FontWeight.Medium, fontSize = 14.sp, lineHeight = 18.sp),
        labelMedium = TextStyle(fontFamily = sans, fontWeight = FontWeight.Medium, fontSize = 12.sp, lineHeight = 16.sp),
        labelSmall = TextStyle(fontFamily = sans, fontWeight = FontWeight.Medium, fontSize = 11.sp, lineHeight = 15.sp),
    )
}

/** Latin instance, for @Preview and any call site outside a [PervagansTheme]. */
val PervagansTypography = pervagansTypography(arabic = false)

/**
 * True when [text] carries Arabic-script characters: the base block, the Arabic
 * Supplement/Extended-A ranges Arabic-script languages use, and the presentation
 * forms some backends still emit.
 */
fun hasArabicScript(text: String): Boolean = text.any { c ->
    val u = c.code
    u in 0x0600..0x06FF || u in 0x0750..0x077F || u in 0x08A0..0x08FF ||
        u in 0xFB50..0xFDFF || u in 0xFE70..0xFEFF
}

/**
 * Family override for *content* whose script need not match the UI locale — a prompt
 * typed in Arabic while the app runs in English, or an Arabic deck opened from an
 * English UI. The locale swap above cannot see those. Returns null to mean "keep the
 * TextStyle's family", which is what `Text(fontFamily = …)` treats as inherit.
 */
fun arabicContentFamily(text: String): FontFamily? = if (hasArabicScript(text)) PlexArabic else null
