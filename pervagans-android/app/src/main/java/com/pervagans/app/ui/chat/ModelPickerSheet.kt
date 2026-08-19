package com.pervagans.app.ui.chat

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.background
import com.pervagans.app.R
import com.pervagans.app.data.model.ModelCatalog
import com.pervagans.app.ui.theme.BrandAlibaba
import com.pervagans.app.ui.theme.BrandAnthropic
import com.pervagans.app.ui.theme.BrandDeepSeek
import com.pervagans.app.ui.theme.BrandGoogle
import com.pervagans.app.ui.theme.BrandOpenAI
import com.pervagans.app.ui.theme.BrandZhipu
import com.pervagans.app.ui.theme.PervagansTheme

// xAI (Grok) monochrome slate + Happy Horse amber — theme-independent brand dots,
// legible on both the dark (#16131F) and light (#FFFFFF) panel surfaces.
private val BrandXai = Color(0xFF71717A)
private val BrandHappyHorse = Color(0xFFF59E0B)

fun brandColor(brand: String): Color = when (brand) {
    "anthropic" -> BrandAnthropic
    "deepseek" -> BrandDeepSeek
    "google" -> BrandGoogle
    "alibaba" -> BrandAlibaba
    "zhipu" -> BrandZhipu
    "xai" -> BrandXai
    "happyhorse" -> BrandHappyHorse
    else -> BrandOpenAI
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ModelPickerSheet(
    currentModel: String,
    plan: String,
    onSelect: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    val extra = PervagansTheme.extra
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = extra.panelSolid,
        // Drive the modal scrim from the Aurora token (DarkScrim .55 / LightScrim
        // .45) instead of BottomSheetDefaults' heavier default, so the overlay
        // matches the web canon rather than washing the canvas ~80/60% dark.
        scrimColor = MaterialTheme.colorScheme.scrim,
    ) {
        Column(Modifier.padding(bottom = 28.dp)) {
            Text(
                text = stringResource(R.string.chat_choose_model),
                style = MaterialTheme.typography.titleLarge,
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp),
            )
            ModelCatalog.MODELS.forEach { m ->
                val allowed = ModelCatalog.allows(plan, m.id)
                val selected = m.id == currentModel
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable(enabled = allowed) { onSelect(m.id) }
                        .padding(horizontal = 20.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        Modifier
                            .size(10.dp)
                            .clip(RoundedCornerShape(4.dp))
                            .background(brandColor(m.brand)),
                    )
                    Spacer(Modifier.width(14.dp))
                    Column(Modifier.weight(1f)) {
                        Text(
                            text = m.name,
                            style = MaterialTheme.typography.titleMedium,
                            color = if (allowed) MaterialTheme.colorScheme.onSurface else extra.muted,
                        )
                    }
                    when {
                        !allowed -> Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Filled.Lock, contentDescription = null, tint = extra.muted, modifier = Modifier.size(15.dp))
                            Spacer(Modifier.width(6.dp))
                            Text(
                                text = ModelCatalog.minPlanLabel(m.id),
                                style = MaterialTheme.typography.labelMedium,
                                color = extra.muted,
                                fontWeight = FontWeight.Medium,
                            )
                        }
                        selected -> Icon(Icons.Filled.Check, contentDescription = stringResource(R.string.chat_selected), tint = extra.primary, modifier = Modifier.size(20.dp))
                    }
                }
            }
        }
    }
}
