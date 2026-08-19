package com.pervagans.app.ui.studio

import android.app.Application
import android.content.Context
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.pervagans.app.PervagansApp
import com.pervagans.app.R
import com.pervagans.app.data.ApiException
import com.pervagans.app.data.MediaItem
import com.pervagans.app.data.model.ModelCatalog
import com.pervagans.app.ui.components.AuroraBackdrop
import com.pervagans.app.ui.components.GradientButton
import com.pervagans.app.ui.components.ReportContentOverlayButton
import com.pervagans.app.ui.components.ReportContentTextButton
import com.pervagans.app.ui.components.ReportKind
import com.pervagans.app.ui.components.ReportedContent
import com.pervagans.app.ui.theme.arabicContentFamily
import com.pervagans.app.util.MediaSaver
import com.pervagans.app.util.NetworkStatus
import com.pervagans.app.util.withAppLocale
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class ImageStudioState(
    val prompt: String = "",
    val model: String = ModelCatalog.DEFAULT_IMAGE_ID,
    val aspect: String = "1:1",
    val plan: String = "free",
    val generating: Boolean = false,
    val imageUrl: String? = null,
    val history: List<MediaItem> = emptyList(),
    val error: String? = null,
    val canRetry: Boolean = true,
)

/** Mapped, localized error + whether a Retry can plausibly succeed. */
internal data class StudioError(val message: String, val canRetry: Boolean, val mfaRequired: Boolean = false)

/**
 * Shared, localized error mapping for all four studios. Maps 401 (re-auth, no retry),
 * 402 (splitting the model-locked vs out-of-credits sub-cases from the server `error`),
 * 429 and 5xx, and falls back to the raw server message. [status]/[rawError]/[mfaRequired]
 * come from an [ApiException] or an SSE `Failed` frame so inline stream errors map the same way.
 */
internal fun friendlyMediaError(
    context: Context,
    status: Int?,
    rawError: String?,
    mfaRequired: Boolean = false,
): StudioError = when {
    status == 401 -> StudioError(context.getString(R.string.studio_error_unauthorized), canRetry = false, mfaRequired = mfaRequired)
    status == 402 -> {
        val raw = rawError?.lowercase().orEmpty()
        val quota = raw.contains("credit") || raw.contains("quota") || raw.contains("out of") || raw.contains("limit")
        StudioError(
            context.getString(if (quota) R.string.studio_error_quota else R.string.studio_error_model_locked),
            canRetry = false,
        )
    }
    status == 429 -> StudioError(context.getString(R.string.studio_error_rate_limited), canRetry = true)
    status != null && status in 500..599 -> StudioError(context.getString(R.string.studio_error_server), canRetry = true)
    // [rawError] is still read above (to split the two 402 sub-cases) but is never DISPLAYED:
    // the Go backend writes it in English only, so echoing it put English on an Arabic user's
    // screen for every status this function does not map.
    else -> StudioError(context.getString(R.string.studio_error_generic), canRetry = true, mfaRequired = mfaRequired)
}

class ImageStudioViewModel(app: Application) : AndroidViewModel(app) {
    private val media = (app as PervagansApp).mediaRepo
    private val authRepo = (app as PervagansApp).authRepo

    private val _state = MutableStateFlow(ImageStudioState())
    val state: StateFlow<ImageStudioState> = _state.asStateFlow()

    init {
        viewModelScope.launch {
            runCatching { authRepo.me() }.getOrNull()?.let { u -> _state.update { it.copy(plan = u.plan) } }
        }
        loadHistory()
    }

    fun setPrompt(v: String) = _state.update { it.copy(prompt = v) }
    fun setModel(v: String) = _state.update { it.copy(model = v) }
    fun setAspect(v: String) = _state.update { it.copy(aspect = v) }
    fun dismissError() = _state.update { it.copy(error = null) }

    /** First system-back drops the current result back to the composer before leaving the studio. */
    fun clearResult() = _state.update { it.copy(imageUrl = null, error = null) }

    fun generate() {
        val s = _state.value
        if (s.prompt.isBlank() || s.generating) return
        _state.update { it.copy(generating = true, error = null, canRetry = true, imageUrl = null) }
        viewModelScope.launch {
            try {
                val urls = media.generateImage(s.model, s.prompt.trim(), s.aspect)
                val first = urls.firstOrNull()
                if (first == null) {
                    _state.update { it.copy(generating = false, imageUrl = null, error = ctx().getString(R.string.image_none_returned), canRetry = true) }
                } else {
                    _state.update { it.copy(generating = false, imageUrl = first) }
                    loadHistory()
                }
            } catch (e: Exception) {
                // Image generation runs on slowClient (180s read / 240s call), so a timeout here
                // is both likely and worth naming: "the connection timed out" and "generation
                // failed" call for different reactions. `e.message` used to be shown raw, which
                // put an English OkHttp string on the screen whatever the app language was.
                val fe = when {
                    e is ApiException -> friendlyMediaError(ctx(), e.status, e.error, e.mfaRequired)
                    else -> StudioError(
                        NetworkStatus.messageFor(ctx(), e) ?: ctx().getString(R.string.studio_error_generic),
                        canRetry = true,
                    )
                }
                _state.update { it.copy(generating = false, error = fe.message, canRetry = fe.canRetry) }
            }
        }
    }

    /**
     * Locale-correct: a bare `getApplication()` resolves against the DEVICE locale, because
     * MainActivity applies the in-app language to the Activity context only. See
     * util/AppLocale.kt — every string this ViewModel built was silently coming out in the
     * phone's language rather than the one picked in Settings.
     */
    private fun ctx(): Context = getApplication<Application>().withAppLocale()

    private fun loadHistory() {
        viewModelScope.launch {
            runCatching { media.listMedia("image") }.getOrNull()?.let { list -> _state.update { it.copy(history = list) } }
        }
    }
}

private fun aspectToFloat(aspect: String): Float {
    val parts = aspect.split(":")
    val w = parts.getOrNull(0)?.toFloatOrNull() ?: 1f
    val h = parts.getOrNull(1)?.toFloatOrNull() ?: 1f
    return if (h > 0f) w / h else 1f
}

@Composable
fun ImageStudioScreen(onBack: () -> Unit) {
    val vm: ImageStudioViewModel = viewModel()
    val state by vm.state.collectAsStateWithLifecycle()
    val extra = com.pervagans.app.ui.theme.PervagansTheme.extra
    var modelMenu by remember { mutableStateOf(false) }
    var previewItem by remember { mutableStateOf<MediaItem?>(null) }

    // Staged back unwinding: first press closes an open preview, then clears the result,
    // and only the final press falls through to chat.
    BackHandler(enabled = previewItem != null || state.imageUrl != null) {
        if (previewItem != null) previewItem = null else vm.clearResult()
    }

    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        AuroraBackdrop()
        Column(
            Modifier
                .fillMaxSize()
                // MainActivity turns off decor fitting and targetSdk 35 forces edge-to-edge,
                // so this screen owns its insets. safeDrawing = system bars ∪ cutout ∪ IME,
                // which is a per-side MAX and not a sum — the IME inset already spans the
                // navigation bar, so padding for both separately would double-count it.
                // It sits OUTSIDE verticalScroll on purpose: that shrinks the scroll
                // viewport when the keyboard opens, which is what lets the focused prompt
                // field scroll itself into view instead of sitting under the keyboard.
                .windowInsetsPadding(WindowInsets.safeDrawing)
                .verticalScroll(rememberScrollState()),
        ) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, stringResource(R.string.studio_back), tint = MaterialTheme.colorScheme.onBackground)
                }
                Text(stringResource(R.string.image_title), style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onBackground)
            }

            Column(Modifier.padding(horizontal = 20.dp)) {
                // Prompt
                Box(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .background(extra.panelSolid)
                        .border(1.dp, extra.borderStrong, RoundedCornerShape(16.dp))
                        .padding(14.dp),
                ) {
                    BasicTextField(
                        value = state.prompt,
                        onValueChange = vm::setPrompt,
                        modifier = Modifier.fillMaxWidth().height(90.dp),
                        // Prompts are typed in either script regardless of the UI locale, so
                        // the family follows the text (see Type.kt).
                        textStyle = LocalTextStyle.current.copy(
                            color = MaterialTheme.colorScheme.onSurface,
                            fontSize = MaterialTheme.typography.bodyLarge.fontSize,
                            fontFamily = arabicContentFamily(state.prompt),
                        ),
                        cursorBrush = SolidColor(extra.primary),
                        decorationBox = { inner ->
                            if (state.prompt.isEmpty()) Text(stringResource(R.string.image_prompt_hint), style = MaterialTheme.typography.bodyLarge, color = extra.muted)
                            inner()
                        },
                    )
                }

                Spacer(Modifier.height(14.dp))
                // Aspect ratios
                Text(stringResource(R.string.image_aspect), style = MaterialTheme.typography.labelMedium, color = extra.muted)
                Spacer(Modifier.height(8.dp))
                Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())) {
                    listOf("1:1", "16:9", "9:16", "4:3", "3:4").forEach { a ->
                        val sel = state.aspect == a
                        Text(
                            a,
                            style = MaterialTheme.typography.labelLarge,
                            color = if (sel) extra.primary else extra.muted,
                            modifier = Modifier
                                .padding(end = 8.dp)
                                .clip(RoundedCornerShape(999.dp))
                                .background(if (sel) extra.primary.copy(alpha = 0.16f) else extra.surface2)
                                .border(1.dp, if (sel) extra.primary.copy(alpha = 0.5f) else extra.border, RoundedCornerShape(999.dp))
                                .clickable { vm.setAspect(a) }
                                .padding(horizontal = 14.dp, vertical = 8.dp),
                        )
                    }
                }

                Spacer(Modifier.height(14.dp))
                // Model selector
                Box {
                    val current = ModelCatalog.imageById(state.model)
                    Row(
                        Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .background(extra.surface2)
                            .border(1.dp, extra.border, RoundedCornerShape(999.dp))
                            .clickable { modelMenu = true }
                            .padding(horizontal = 14.dp, vertical = 9.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(current?.name ?: state.model, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurface)
                    }
                    DropdownMenu(expanded = modelMenu, onDismissRequest = { modelMenu = false }) {
                        ModelCatalog.IMAGE_MODELS.forEach { m ->
                            val allowed = ModelCatalog.allowsImage(state.plan, m.id)
                            DropdownMenuItem(
                                enabled = allowed,
                                text = { Text(m.name, color = if (allowed) MaterialTheme.colorScheme.onSurface else extra.muted) },
                                trailingIcon = {
                                    when {
                                        !allowed -> Icon(Icons.Filled.Lock, null, tint = extra.muted, modifier = Modifier.size(15.dp))
                                        state.model == m.id -> Icon(Icons.Filled.Check, null, tint = extra.primary, modifier = Modifier.size(18.dp))
                                        else -> {}
                                    }
                                },
                                onClick = { modelMenu = false; vm.setModel(m.id) },
                            )
                        }
                    }
                }

                Spacer(Modifier.height(18.dp))
                GradientButton(
                    text = if (state.generating) stringResource(R.string.image_creating) else stringResource(R.string.image_generate),
                    onClick = { vm.generate() },
                    enabled = state.prompt.isNotBlank(),
                    loading = state.generating,
                )

                state.error?.let {
                    Spacer(Modifier.height(12.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                        // Retry is only offered for statuses that could plausibly succeed on a repeat
                        // (429/5xx/network) — 401/402 are suppressed since a retry can't clear them.
                        if (state.canRetry) {
                            Spacer(Modifier.width(10.dp))
                            Text(
                                stringResource(R.string.studio_retry),
                                style = MaterialTheme.typography.labelLarge,
                                color = extra.primary,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(999.dp))
                                    .background(extra.primary.copy(alpha = 0.16f))
                                    .border(1.dp, extra.primary.copy(alpha = 0.5f), RoundedCornerShape(999.dp))
                                    .clickable { vm.generate() }
                                    .padding(horizontal = 14.dp, vertical = 6.dp),
                            )
                        }
                    }
                }

                Spacer(Modifier.height(18.dp))
                // Result
                Box(
                    Modifier
                        .fillMaxWidth()
                        .aspectRatio(aspectToFloat(state.aspect))
                        .clip(RoundedCornerShape(16.dp))
                        .background(extra.surface2)
                        .border(1.dp, extra.border, RoundedCornerShape(16.dp)),
                    contentAlignment = Alignment.Center,
                ) {
                    when {
                        state.generating -> Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            CircularProgressIndicator(color = extra.primary)
                            Spacer(Modifier.height(12.dp))
                            Text(stringResource(R.string.image_creating_status), style = MaterialTheme.typography.bodyMedium, color = extra.muted)
                        }
                        state.imageUrl != null -> AsyncImage(
                            model = state.imageUrl,
                            contentDescription = stringResource(R.string.image_result_cd),
                            contentScale = ContentScale.Fit,
                            modifier = Modifier.fillMaxSize(),
                        )
                        else -> Text(stringResource(R.string.image_placeholder), style = MaterialTheme.typography.bodyMedium, color = extra.muted)
                    }
                    state.imageUrl?.takeIf { !state.generating }?.let { url ->
                        // generate() refreshes history right after a success, so the server id
                        // for the result we are showing is usually already in hand; when the
                        // refresh has not landed the URL alone still identifies the asset.
                        MediaActionsOverlay(
                            url,
                            isVideo = false,
                            modifier = Modifier.align(Alignment.TopEnd).padding(10.dp),
                            report = ReportedContent(
                                kind = ReportKind.IMAGE,
                                contentId = state.history.firstOrNull { it.url == url }?.id.orEmpty(),
                                model = state.model,
                                prompt = state.prompt.trim(),
                                reference = url,
                            ),
                        )
                    }
                }

                if (state.history.isNotEmpty()) {
                    Spacer(Modifier.height(22.dp))
                    Text(stringResource(R.string.image_recent), style = MaterialTheme.typography.titleSmall, color = extra.muted)
                    Spacer(Modifier.height(10.dp))
                    LazyRow {
                        items(state.history, key = { it.id }) { item ->
                            AsyncImage(
                                model = item.url,
                                contentDescription = item.prompt,
                                contentScale = ContentScale.Crop,
                                modifier = Modifier
                                    .padding(end = 10.dp)
                                    .size(96.dp)
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(extra.surface2)
                                    .clickable { previewItem = item },
                            )
                        }
                    }
                }
                Spacer(Modifier.height(28.dp))
            }
        }

        previewItem?.let { item ->
            Dialog(onDismissRequest = { previewItem = null }) {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(20.dp))
                        .background(extra.panelSolid)
                        .border(1.dp, extra.borderStrong, RoundedCornerShape(20.dp))
                        .padding(16.dp),
                ) {
                    AsyncImage(
                        model = item.url,
                        contentDescription = item.prompt,
                        contentScale = ContentScale.Fit,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(extra.surface2),
                    )
                    if (item.prompt.isNotBlank()) {
                        Spacer(Modifier.height(12.dp))
                        // A saved prompt can be Arabic while the app runs in English; the
                        // locale-driven type ramp cannot see that, so the family is picked
                        // from the string itself (see Type.kt).
                        Text(
                            item.prompt,
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurface,
                            fontFamily = arabicContentFamily(item.prompt),
                        )
                    }
                    Spacer(Modifier.height(14.dp))
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
                        ReportContentTextButton(
                            ReportedContent(
                                kind = ReportKind.IMAGE,
                                contentId = item.id,
                                model = item.model,
                                prompt = item.prompt,
                                reference = item.url,
                            ),
                        )
                        Spacer(Modifier.width(4.dp))
                        Text(
                            stringResource(R.string.studio_close),
                            style = MaterialTheme.typography.labelLarge,
                            color = extra.muted,
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .clickable { previewItem = null }
                                .padding(horizontal = 14.dp, vertical = 8.dp),
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(
                            stringResource(R.string.image_use_prompt),
                            style = MaterialTheme.typography.labelLarge,
                            color = extra.primary,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .background(extra.primary.copy(alpha = 0.16f))
                                .border(1.dp, extra.primary.copy(alpha = 0.5f), RoundedCornerShape(999.dp))
                                .clickable { vm.setPrompt(item.prompt); previewItem = null }
                                .padding(horizontal = 14.dp, vertical = 8.dp),
                        )
                    }
                }
            }
        }
    }
}

/**
 * Small translucent Report + Save + Share row overlaid on a generated media result.
 * Saving/sharing run off the main thread; a Toast reports the outcome. [isVideo] routes Save
 * to the Movies vs Pictures collection. [report] carries the metadata the safety report needs;
 * it is non-null for anything the app generated, which is what Play's generative-AI policy
 * requires a reporting affordance on.
 */
@Composable
internal fun MediaActionsOverlay(
    url: String,
    isVideo: Boolean,
    modifier: Modifier = Modifier,
    report: ReportedContent? = null,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        report?.let { ReportContentOverlayButton(it) }
        MediaActionButton(Icons.Filled.Download, stringResource(R.string.studio_save_to_gallery)) {
            scope.launch {
                val app = context.applicationContext as PervagansApp
                val uri = if (isVideo) MediaSaver.saveVideoToGallery(context, url, app)
                else MediaSaver.saveImageToGallery(context, url, app)
                Toast.makeText(
                    context,
                    context.getString(if (uri != null) R.string.studio_saved_to_gallery else R.string.studio_save_failed),
                    Toast.LENGTH_SHORT,
                ).show()
            }
        }
        MediaActionButton(Icons.Filled.Share, stringResource(R.string.studio_share)) {
            scope.launch {
                val app = context.applicationContext as PervagansApp
                if (!MediaSaver.shareMedia(context, url, app)) {
                    Toast.makeText(context, context.getString(R.string.studio_share_failed), Toast.LENGTH_SHORT).show()
                }
            }
        }
    }
}

@Composable
private fun MediaActionButton(icon: ImageVector, contentDescription: String, onClick: () -> Unit) {
    Box(
        Modifier
            .size(34.dp)
            .clip(CircleShape)
            .background(Color.Black.copy(alpha = 0.5f))
            .clickable { onClick() },
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, contentDescription, tint = Color.White, modifier = Modifier.size(18.dp))
    }
}
