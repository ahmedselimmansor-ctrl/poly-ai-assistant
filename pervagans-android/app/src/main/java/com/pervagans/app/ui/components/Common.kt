package com.pervagans.app.ui.components

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.pervagans.app.R
import com.pervagans.app.ui.theme.OnAccentDark
import com.pervagans.app.ui.theme.PervagansTheme

/** The Pervagans brand star, rounded. */
@Composable
fun BrandMark(size: Dp = 56.dp, modifier: Modifier = Modifier) {
    Image(
        painter = painterResource(id = R.drawable.brand_icon),
        contentDescription = "Pervagans",
        modifier = modifier
            .size(size)
            .clip(RoundedCornerShape(size * 0.26f)),
    )
}

/** Brand mark wrapped in a soft indigo halo — for hero / empty states. */
@Composable
fun GlowingBrandMark(size: Dp = 60.dp, modifier: Modifier = Modifier) {
    val extra = PervagansTheme.extra
    Box(modifier, contentAlignment = Alignment.Center) {
        Box(
            Modifier
                .size(size * 2.6f)
                .background(
                    Brush.radialGradient(
                        listOf(extra.primary.copy(alpha = 0.30f), extra.purple.copy(alpha = 0.10f), Color.Transparent),
                    ),
                ),
        )
        BrandMark(size)
    }
}

/** Shared button metrics — 52dp tall pill on the 12dp control radius. */
private val ButtonShape = RoundedCornerShape(12.dp)

/**
 * Brand gradient encoded at an explicit 135° (top-left → bottom-right) with the
 * three-stop indigo → #9A86FB → violet ramp. Light/dark endpoints mirror the web tokens.
 */
@Composable
private fun brandGradient135(isDark: Boolean): Brush = remember(isDark) {
    val stops: Array<Pair<Float, Color>> = if (isDark) {
        arrayOf(
            0.0f to Color(0xFF818CF8),
            0.5f to Color(0xFF9A86FB),
            1.0f to Color(0xFFA78BFA),
        )
    } else {
        arrayOf(
            0.0f to Color(0xFF4F46E5),
            0.5f to Color(0xFF7C6DF0),
            1.0f to Color(0xFF6D28D9),
        )
    }
    Brush.linearGradient(
        colorStops = stops,
        start = Offset.Zero,          // top-left
        end = Offset.Infinite,        // bottom-right → 135°
    )
}

/** Primary CTA with the signature indigo→violet brand gradient. */
@Composable
fun GradientButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    loading: Boolean = false,
) {
    val extra = PervagansTheme.extra
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val active = enabled && !loading
    // press → scale(.98) + lift (shadow rises)
    val scale by animateFloatAsState(if (pressed && active) 0.98f else 1f, label = "btnScale")
    val elevation by animateDpAsState(
        if (!enabled) 0.dp else if (pressed) 14.dp else 8.dp,
        label = "btnElev",
    )

    val bg = Modifier
        .graphicsLayer {
            scaleX = scale
            scaleY = scale
        }
        .fillMaxWidth()
        .height(52.dp)
        // brand drop-shadow ≈ 0 8px 22px -10px #818CF8 (tinted spot/ambient)
        .then(
            if (enabled) Modifier.shadow(
                elevation = elevation,
                shape = ButtonShape,
                ambientColor = extra.primary,
                spotColor = extra.primary,
            ) else Modifier,
        )
        .clip(ButtonShape)
        .then(
            if (enabled) Modifier.background(brandGradient135(extra.isDark))
            else Modifier.background(extra.surface2),
        )
        .clickable(
            interactionSource = interaction,
            indication = null,
            enabled = active,
            onClick = onClick,
        )
    Box(modifier.then(bg), contentAlignment = Alignment.Center) {
        // inset top highlight
        if (enabled) {
            Box(
                Modifier
                    .fillMaxSize()
                    .clip(ButtonShape)
                    .background(
                        Brush.verticalGradient(
                            0.0f to Color.White.copy(alpha = 0.20f),
                            0.5f to Color.Transparent,
                            1.0f to Color.Transparent,
                        ),
                    ),
            )
        }
        if (loading) {
            CircularProgressIndicator(Modifier.size(22.dp), color = OnAccentDark, strokeWidth = 2.dp)
        } else {
            Text(
                text = text,
                color = if (enabled) OnAccentDark else extra.muted,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
            )
        }
    }
}

/** Secondary action — panel fill + 1dp strong border + ink label. */
@Composable
fun SecondaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val extra = PervagansTheme.extra
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed && enabled) 0.98f else 1f, label = "secScale")
    Box(
        modifier
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .fillMaxWidth()
            .height(52.dp)
            .clip(ButtonShape)
            .background(extra.panelSolid)
            .border(BorderStroke(1.dp, extra.borderStrong), ButtonShape)
            .clickable(
                interactionSource = interaction,
                indication = null,
                enabled = enabled,
                onClick = onClick,
            ),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = text,
            color = if (enabled) MaterialTheme.colorScheme.onSurface else extra.muted,
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

/** Ghost action — transparent fill + muted-ink label. */
@Composable
fun GhostButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val extra = PervagansTheme.extra
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed && enabled) 0.98f else 1f, label = "ghostScale")
    Box(
        modifier
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .fillMaxWidth()
            .height(52.dp)
            .clip(ButtonShape)
            .clickable(
                interactionSource = interaction,
                indication = null,
                enabled = enabled,
                onClick = onClick,
            ),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = text,
            color = if (enabled) extra.ink2 else extra.muted,
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.SemiBold,
        )
    }
}
