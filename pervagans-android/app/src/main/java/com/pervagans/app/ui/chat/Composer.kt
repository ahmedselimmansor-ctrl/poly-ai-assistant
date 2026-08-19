package com.pervagans.app.ui.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.Language
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.pervagans.app.R
import com.pervagans.app.data.model.ModelCatalog
import com.pervagans.app.ui.theme.OnAccentDark
import com.pervagans.app.ui.theme.PervagansTheme

@Composable
fun Composer(
    input: String,
    // Current chat model id + a setter. NOT defaulted: these drive the vision guard below, and a
    // default `onSwitchModel = {}` meant the one call site silently got a no-op — the composer
    // claimed it had switched to a vision model while the attachment went to a model that can't
    // read images. Required parameters make that impossible to reintroduce.
    modelId: String,
    onSwitchModel: (String) -> Unit,
    modelName: String,
    modelBrand: String,
    sending: Boolean,
    webSearch: Boolean,
    pendingImages: List<PendingImage>,
    onInput: (String) -> Unit,
    onSend: () -> Unit,
    onStop: () -> Unit,
    onModelClick: () -> Unit,
    onToggleWeb: () -> Unit,
    onAttach: () -> Unit,
    onRemoveImage: (String) -> Unit,
    onVoice: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val extra = PervagansTheme.extra
    var focused by remember { mutableStateOf(false) }

    // Resolve the active model so we can read its `vision` capability.
    val currentModel = ModelCatalog.byId(modelId)
    var visionNote by remember { mutableStateOf(false) }
    // Vision guard (mirrors web page.tsx): when an image is attached while the
    // active model can't read images, auto-switch to a vision-capable model
    // (same brand when possible) and surface a note — instead of silently
    // sending an unusable attachment to a non-vision model.
    LaunchedEffect(pendingImages.size, currentModel?.id) {
        if (pendingImages.isEmpty()) {
            visionNote = false
            return@LaunchedEffect
        }
        val model = currentModel ?: return@LaunchedEffect   // unknown id → leave the choice alone
        if (!model.vision) {
            onSwitchModel(ModelCatalog.pickVisionModel(model.id))
            visionNote = true
        }
    }
    val shellShape = RoundedCornerShape(18.dp)
    // Low-alpha masked rim (mirrors web `.composer::before`): 135deg indigo@26% →
    // violet@22% (mid) → border — never the full-saturation brand gradient.
    val rim = Brush.linearGradient(
        0f to extra.primary.copy(alpha = 0.26f),
        0.55f to extra.purple.copy(alpha = 0.22f),
        1f to extra.border,
    )
    Column(
        modifier
            .fillMaxWidth()
            // Focus glow: soft ~48dp indigo blur behind the surface + base drop
            // shadow / edge highlight (web `.composer:focus-within` box-shadow).
            .shadow(
                elevation = if (focused) 24.dp else 10.dp,
                shape = shellShape,
                ambientColor = extra.primary,
                spotColor = extra.primary,
            )
            .clip(shellShape)
            .background(extra.panelSolid)
            .border(1.dp, rim, shellShape)
            .padding(start = 14.dp, end = 14.dp, top = 14.dp, bottom = 10.dp),
    ) {
        if (visionNote) {
            // Inline status (mirrors web `.vision-note`): confirms the auto-switch
            // so the user knows their image will actually be read. Localized inline
            // (AR/EN) to match web's inline note strings.
            val ar = LocalConfiguration.current.locales[0].language == "ar"
            Text(
                text = if (ar) "التبديل لنموذج يدعم الرؤية" else "Switched to a vision model",
                style = MaterialTheme.typography.labelSmall,
                color = extra.primary,
                modifier = Modifier
                    .padding(bottom = 8.dp)
                    .semantics { liveRegion = LiveRegionMode.Polite },
            )
        }
        if (pendingImages.isNotEmpty()) {
            LazyRow(Modifier.fillMaxWidth().padding(bottom = 8.dp)) {
                items(pendingImages, key = { it.id }) { img ->
                    val removeImageDesc = stringResource(R.string.chat_remove_image)
                    Box(Modifier.padding(end = 8.dp)) {
                        AsyncImage(
                            model = img.uri,
                            contentDescription = null,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.size(56.dp).clip(RoundedCornerShape(10.dp)).background(extra.surface2),
                        )
                        Box(
                            Modifier
                                .align(Alignment.TopEnd)
                                .padding(2.dp)
                                .minimumInteractiveComponentSize()
                                .size(18.dp)
                                .clip(RoundedCornerShape(9.dp))
                                .background(extra.bg2)
                                .border(1.dp, extra.border, RoundedCornerShape(9.dp))
                                .clickable { onRemoveImage(img.id) }
                                .semantics {
                                    role = Role.Button
                                    contentDescription = removeImageDesc
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(Icons.Filled.Close, removeImageDesc, tint = extra.muted, modifier = Modifier.size(12.dp))
                        }
                    }
                }
            }
        }

        BasicTextField(
            value = input,
            onValueChange = onInput,
            modifier = Modifier.fillMaxWidth().heightIn(min = 28.dp, max = 168.dp).padding(vertical = 6.dp, horizontal = 2.dp).onFocusChanged { focused = it.isFocused },
            textStyle = LocalTextStyle.current.copy(
                color = MaterialTheme.colorScheme.onSurface,
                fontSize = MaterialTheme.typography.bodyLarge.fontSize,
            ),
            cursorBrush = SolidColor(extra.primary),
            decorationBox = { inner ->
                if (input.isEmpty()) {
                    Text(stringResource(R.string.chat_composer_placeholder), style = MaterialTheme.typography.bodyLarge, color = extra.muted)
                }
                inner()
            },
        )

        val selectModelDesc = stringResource(R.string.chat_select_model_current, modelName)
        Row(Modifier.fillMaxWidth().padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            // Model pill (name truncated so the bar never overflows)
            Row(
                Modifier
                    .minimumInteractiveComponentSize()
                    .widthIn(max = 150.dp)
                    .clip(RoundedCornerShape(999.dp))
                    .background(extra.panelSolid.copy(alpha = 0.6f))
                    .border(1.dp, extra.border, RoundedCornerShape(999.dp))
                    .clickable(enabled = !sending) { onModelClick() }
                    .semantics {
                        role = Role.Button
                        contentDescription = selectModelDesc
                    }
                    .padding(start = 8.dp, end = 6.dp, top = 6.dp, bottom = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                // Small brand glyph (rounded-square mark, not a dot).
                Box(Modifier.size(14.dp).clip(RoundedCornerShape(5.dp)).background(brandColor(modelBrand)))
                Spacer(Modifier.width(7.dp))
                Text(
                    modelName,
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.widthIn(max = 96.dp),
                )
                Icon(Icons.Filled.KeyboardArrowDown, null, tint = extra.muted, modifier = Modifier.size(18.dp))
            }

            Spacer(Modifier.width(6.dp))
            BarIcon(Icons.Filled.Add, stringResource(R.string.chat_attach_image), active = false, enabled = !sending, onClick = onAttach)
            Spacer(Modifier.width(6.dp))
            BarIcon(Icons.Filled.Language, stringResource(R.string.chat_web_search), active = webSearch, enabled = !sending, onClick = onToggleWeb)
            Spacer(Modifier.width(6.dp))
            BarIcon(Icons.Filled.Mic, stringResource(R.string.chat_voice), active = false, enabled = !sending, onClick = onVoice)

            Spacer(Modifier.weight(1f))

            val canSend = input.isNotBlank() || pendingImages.isNotEmpty()
            val ready = !sending && canSend
            val sendDesc = stringResource(R.string.chat_send)
            val stopDesc = stringResource(R.string.chat_stop)
            val sendShape = RoundedCornerShape(9.dp)
            val error = MaterialTheme.colorScheme.error
            Box(
                Modifier
                    .minimumInteractiveComponentSize()
                    .height(30.dp)
                    .widthIn(min = 34.dp)
                    .clip(sendShape)
                    .then(
                        when {
                            ready -> Modifier.background(extra.brandGradient)
                            sending -> Modifier
                                .background(error.copy(alpha = 0.14f))
                                .border(1.dp, error.copy(alpha = 0.34f), sendShape)
                            else -> Modifier
                                .background(extra.surface2)
                                .border(1.dp, extra.border, sendShape)
                                .alpha(0.6f)
                        },
                    )
                    .clickable(enabled = sending || canSend) { if (sending) onStop() else onSend() }
                    .semantics {
                        role = Role.Button
                        contentDescription = if (sending) stopDesc else sendDesc
                    }
                    .padding(horizontal = 10.dp),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = if (sending) Icons.Filled.Stop else Icons.AutoMirrored.Filled.ArrowForward,
                    contentDescription = if (sending) stopDesc else sendDesc,
                    tint = when {
                        ready -> OnAccentDark
                        sending -> error
                        else -> extra.muted
                    },
                    modifier = Modifier.size(18.dp),
                )
            }
        }
    }
}

@Composable
private fun BarIcon(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    desc: String,
    active: Boolean,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    val extra = PervagansTheme.extra
    // 28dp rounded-square (r9) — transparent idle / indigo-soft active (web
    // `.add-btn` / `.cmpr-icon`, whose `--cyan*` tokens resolve to the indigo primary).
    val shape = RoundedCornerShape(9.dp)
    Box(
        Modifier
            .minimumInteractiveComponentSize()
            .size(28.dp)
            .clip(shape)
            .background(if (active) extra.primary.copy(alpha = 0.12f) else Color.Transparent)
            .border(1.dp, if (active) extra.primary.copy(alpha = 0.34f) else extra.border, shape)
            .clickable(enabled = enabled) { onClick() }
            .semantics {
                role = Role.Button
                contentDescription = desc
            },
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, desc, tint = if (active) extra.primary else extra.muted, modifier = Modifier.size(17.dp))
    }
}
