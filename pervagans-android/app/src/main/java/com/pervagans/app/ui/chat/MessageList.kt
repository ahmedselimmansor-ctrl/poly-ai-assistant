package com.pervagans.app.ui.chat

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.Psychology
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.pervagans.app.R
import com.pervagans.app.ui.theme.PervagansTheme

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun MessageList(
    messages: List<UiMessage>,
    listState: LazyListState,
    onCopy: (String) -> Unit,
    onEdit: (String) -> Unit,
    onRegenerate: () -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val lastAssistantId = messages.lastOrNull { it.role == "assistant" }?.id
    LazyColumn(
        modifier = modifier,
        state = listState,
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 16.dp),
    ) {
        itemsIndexed(messages, key = { _, it -> it.id }) { index, msg ->
            var menu by remember(msg.id) { mutableStateOf(false) }
            // Grouped Q&A rhythm: tight within a user+assistant pair, wider between turns.
            val topGap = when {
                index == 0 -> 0.dp
                msg.role == "user" -> 32.dp
                else -> 20.dp
            }
            Box(
                Modifier
                    .padding(top = topGap)
                    .fillMaxWidth()
                    .pointerInput(msg.id) {
                        detectTapGestures(onLongPress = { menu = true })
                    },
            ) {
                if (msg.role == "user") UserBubble(msg) else AssistantMessage(msg, onRetry = onRetry)
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    if (msg.content.isNotBlank()) {
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.chat_copy)) },
                            leadingIcon = { Icon(Icons.Filled.ContentCopy, null) },
                            onClick = { menu = false; onCopy(msg.content) },
                        )
                    }
                    if (msg.role == "user") {
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.chat_edit)) },
                            leadingIcon = { Icon(Icons.Filled.Edit, null) },
                            onClick = { menu = false; onEdit(msg.id) },
                        )
                    }
                    if (msg.role == "assistant" && msg.id == lastAssistantId && !msg.streaming) {
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.chat_regenerate)) },
                            leadingIcon = { Icon(Icons.Filled.Refresh, null) },
                            onClick = { menu = false; onRegenerate() },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun UserBubble(msg: UiMessage) {
    val extra = PervagansTheme.extra
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
        Column(horizontalAlignment = Alignment.End) {
            if (msg.imageCount > 0) {
                Row(
                    Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .background(extra.surface2)
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Filled.Image, null, tint = extra.muted, modifier = Modifier.size(15.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(pluralStringResource(R.plurals.chat_image_count, msg.imageCount, msg.imageCount), style = MaterialTheme.typography.labelMedium, color = extra.muted)
                }
                Spacer(Modifier.height(6.dp))
            }
            if (msg.content.isNotBlank()) {
                Box(
                    Modifier
                        .widthIn(max = 300.dp)
                        .shadow(
                            elevation = 6.dp,
                            shape = RoundedCornerShape(18.dp),
                            ambientColor = extra.primary.copy(alpha = 0.20f),
                            spotColor = extra.primary.copy(alpha = 0.28f),
                        )
                        .clip(RoundedCornerShape(18.dp))
                        .background(extra.surface2)
                        // Subtle brand tint over surface-2 (indigo top → violet foot) + inset top edge-highlight.
                        .background(
                            Brush.verticalGradient(
                                0f to extra.primary.copy(alpha = 0.16f),
                                0.5f to extra.purple.copy(alpha = 0.07f),
                                1f to Color.Transparent,
                            ),
                        )
                        // Cool indigo hairline edge.
                        .border(1.dp, extra.indigo.copy(alpha = 0.30f), RoundedCornerShape(18.dp))
                        .padding(horizontal = 18.dp, vertical = 11.dp),
                ) {
                    Text(
                        msg.content,
                        style = MaterialTheme.typography.bodyLarge.copy(fontSize = 14.5.sp),
                        color = MaterialTheme.colorScheme.onSurface,
                    )
                }
            }
        }
    }
}

@Composable
private fun AssistantMessage(msg: UiMessage, onRetry: () -> Unit) {
    val extra = PervagansTheme.extra
    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
        // 2dp brand gradient rail marking the assistant turn.
        Box(
            Modifier
                .width(2.dp)
                .fillMaxHeight()
                .clip(RoundedCornerShape(1.dp))
                .background(extra.brandGradient),
        )
        AssistantBody(msg, onRetry, Modifier.padding(start = 16.dp))
    }
}

@Composable
private fun AssistantBody(msg: UiMessage, onRetry: () -> Unit, modifier: Modifier = Modifier) {
    val extra = PervagansTheme.extra
    Column(modifier.fillMaxWidth()) {
        if (msg.reasoning.isNotBlank()) {
            ReasoningPanel(
                text = msg.reasoning.trim(),
                autoOpen = msg.content.isBlank() && msg.streaming,
            )
            Spacer(Modifier.height(10.dp))
        }
        when {
            msg.content.isBlank() && msg.streaming -> {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TypingDots()
                    if (!msg.status.isNullOrBlank()) {
                        Spacer(Modifier.width(10.dp))
                        Text(msg.status, style = MaterialTheme.typography.bodyMedium, color = extra.muted)
                    }
                }
            }
            msg.failed && msg.content.isBlank() -> {
                Text(stringResource(R.string.chat_error_generic), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
                Spacer(Modifier.height(8.dp))
                RetryButton(onRetry)
            }
            else -> {
                MarkdownText(text = msg.content, modifier = Modifier.fillMaxWidth())
                if (msg.failed) {
                    Spacer(Modifier.height(6.dp))
                    Text(stringResource(R.string.chat_response_interrupted), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                    Spacer(Modifier.height(8.dp))
                    RetryButton(onRetry)
                }
            }
        }
    }
}

@Composable
private fun RetryButton(onRetry: () -> Unit) {
    val extra = PervagansTheme.extra
    Row(
        Modifier
            .clip(RoundedCornerShape(10.dp))
            .border(1.dp, extra.primary.copy(alpha = 0.28f), RoundedCornerShape(10.dp))
            .clickable { onRetry() }
            .padding(horizontal = 12.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Filled.Refresh, null, tint = extra.primary, modifier = Modifier.size(15.dp))
        Spacer(Modifier.width(6.dp))
        Text(stringResource(R.string.chat_retry), style = MaterialTheme.typography.labelLarge, color = extra.primary)
    }
}

@Composable
private fun ReasoningPanel(text: String, autoOpen: Boolean) {
    val extra = PervagansTheme.extra
    var expanded by remember { mutableStateOf(false) }
    val open = expanded || autoOpen
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(extra.surface2)
            .padding(horizontal = 12.dp, vertical = 10.dp),
    ) {
        Row(
            Modifier.fillMaxWidth().clickable { expanded = !expanded },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Filled.Psychology, null, tint = extra.muted, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(8.dp))
            Text(stringResource(R.string.chat_reasoning), style = MaterialTheme.typography.labelLarge, color = extra.muted, modifier = Modifier.weight(1f))
            Icon(
                if (open) Icons.Filled.KeyboardArrowUp else Icons.Filled.KeyboardArrowDown,
                contentDescription = if (open) stringResource(R.string.chat_collapse) else stringResource(R.string.chat_expand),
                tint = extra.muted,
                modifier = Modifier.size(18.dp),
            )
        }
        if (open) {
            Spacer(Modifier.height(8.dp))
            Text(text, style = MaterialTheme.typography.bodySmall, color = extra.muted)
        }
    }
}

@Composable
private fun TypingDots() {
    val extra = PervagansTheme.extra
    val transition = rememberInfiniteTransition(label = "typing")
    Row {
        repeat(3) { index ->
            val a by transition.animateFloat(
                initialValue = 0.25f,
                targetValue = 1f,
                animationSpec = infiniteRepeatable(
                    animation = tween(600, delayMillis = index * 160),
                    repeatMode = RepeatMode.Reverse,
                ),
                label = "dot$index",
            )
            Box(
                Modifier
                    .padding(end = 5.dp)
                    .size(7.dp)
                    .alpha(a)
                    .clip(CircleShape)
                    .background(extra.primary),
            )
        }
    }
}
