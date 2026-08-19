package com.pervagans.app.ui.studio

import android.app.Application
import android.content.Context
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.IosShare
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.pervagans.app.PervagansApp
import com.pervagans.app.R
import com.pervagans.app.data.ApiException
import com.pervagans.app.data.model.Deck
import com.pervagans.app.data.model.DeckSummary
import com.pervagans.app.data.model.Slide
import com.pervagans.app.ui.components.AuroraBackdrop
import com.pervagans.app.ui.components.GradientButton
import com.pervagans.app.ui.components.ReportContentBarButton
import com.pervagans.app.ui.components.ReportKind
import com.pervagans.app.ui.components.ReportedContent
import com.pervagans.app.ui.theme.PervagansTheme
import com.pervagans.app.ui.theme.arabicContentFamily
import com.pervagans.app.ui.theme.pervagansTypography
import com.pervagans.app.util.NetworkStatus
import com.pervagans.app.util.withAppLocale
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class PresentationState(
    val prompt: String = "",
    val slideCount: Int = 8,
    val locale: String = "en",
    val generating: Boolean = false,
    val phase: String = "",
    val deck: Deck? = null,
    val history: List<DeckSummary> = emptyList(),
    val error: String? = null,
)

class PresentationViewModel(app: Application) : AndroidViewModel(app) {
    private val repo = (app as PervagansApp).decksRepo
    private val _state = MutableStateFlow(PresentationState())
    val state: StateFlow<PresentationState> = _state.asStateFlow()
    private var pollJob: Job? = null

    init { loadHistory() }

    /** Cancel any in-flight generation poll so a long poll loop can't outlive the screen. */
    fun cancelActive() {
        pollJob?.cancel()
        pollJob = null
        _state.update { it.copy(generating = false) }
    }

    fun setPrompt(v: String) = _state.update { it.copy(prompt = v) }
    fun setLocale(v: String) = _state.update { it.copy(locale = v) }
    fun setCount(v: Int) = _state.update { it.copy(slideCount = v.coerceIn(3, 20)) }
    fun back() = _state.update { it.copy(deck = null, phase = "", error = null) }
    fun dismissError() = _state.update { it.copy(error = null) }

    fun generate() {
        val s = _state.value
        if (s.prompt.isBlank() || s.generating) return
        _state.update { it.copy(generating = true, error = null, phase = "structure", deck = null) }
        pollJob?.cancel()
        pollJob = viewModelScope.launch {
            try {
                val jobId = repo.generate(s.prompt.trim(), s.slideCount, "aurora", s.locale)
                var tries = 0
                var errs = 0
                while (tries < 120) {
                    delay(1800)
                    tries++
                    // A transient poll failure must not kill a job that's still generating server-side.
                    val job = try {
                        repo.jobStatus(jobId)
                    } catch (c: kotlinx.coroutines.CancellationException) {
                        throw c
                    } catch (e: Exception) {
                        if (e is ApiException && e.status == 402) throw e
                        if (++errs >= 6) throw e
                        continue
                    }
                    errs = 0
                    _state.update { it.copy(phase = job.phase) }
                    when {
                        job.phase == "done" && job.deck != null -> {
                            _state.update { it.copy(deck = job.deck, generating = false) }
                            loadHistory()
                            return@launch
                        }
                        job.phase == "failed" -> {
                            // job.error is the backend's own English prose. Not shown for the
                            // same reason friendly() no longer shows ApiException.error.
                            _state.update {
                                it.copy(error = ctx().getString(R.string.studio_error_generic), generating = false)
                            }
                            return@launch
                        }
                    }
                }
                _state.update { it.copy(error = ctx().getString(R.string.pres_error_timeout), generating = false) }
            } catch (e: Exception) {
                _state.update { it.copy(error = friendly(e), generating = false) }
            }
        }
    }

    /**
     * Opening a deck from the history list used to be a coin flip: the fetch was wrapped in
     * `runCatching{}.getOrNull()?.let{}`, so a failure did nothing whatsoever — the tap was
     * indistinguishable from the app having frozen. The composer already renders `error`, so
     * the failure reuses that rather than adding a second surface.
     */
    fun openDeck(id: String) {
        viewModelScope.launch {
            try {
                val d = repo.get(id)
                _state.update { it.copy(deck = d, error = null) }
            } catch (e: Exception) {
                _state.update {
                    it.copy(error = NetworkStatus.messageFor(ctx(), e) ?: ctx().getString(R.string.pres_open_failed))
                }
            }
        }
    }

    private fun loadHistory() {
        viewModelScope.launch {
            runCatching { repo.list() }.getOrNull()?.let { list -> _state.update { it.copy(history = list) } }
        }
    }

    /**
     * `e.message` used to be the last resort here, which meant OkHttp's English socket text
     * reached an Arabic user's screen on every offline attempt. A transport failure is now
     * named as one, and `ApiException.error` — written by the Go backend, which has one
     * language — is no longer echoed.
     */
    private fun friendly(e: Throwable): String {
        val c = ctx()
        NetworkStatus.messageFor(c, e)?.let { return it }
        return when {
            e is ApiException && e.status == 402 -> c.getString(R.string.pres_error_plan)
            else -> c.getString(R.string.pres_error_generic)
        }
    }

    /**
     * Locale-correct: a bare `getApplication()` resolves against the DEVICE locale, because
     * MainActivity applies the in-app language to the Activity context only. See
     * util/AppLocale.kt — this was silently serving English copy to Arabic users.
     */
    private fun ctx(): Context = getApplication<Application>().withAppLocale()
}

@Composable
fun PresentationScreen(onBack: () -> Unit) {
    val vm: PresentationViewModel = viewModel()
    val state by vm.state.collectAsStateWithLifecycle()
    DisposableEffect(Unit) { onDispose { vm.cancelActive() } }
    val deck = state.deck
    // First system-back unwinds an open deck to the composer; only then exit to chat.
    BackHandler(enabled = deck != null) { vm.back() }
    if (deck != null) {
        DeckViewer(deck, onBack = { vm.back() })
    } else {
        PresentationComposer(state, vm, onBack)
    }
}

@Composable
private fun PresentationComposer(state: PresentationState, vm: PresentationViewModel, onBack: () -> Unit) {
    val extra = PervagansTheme.extra
    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        AuroraBackdrop()
        // safeDrawing = system bars ∪ cutout ∪ IME, a per-side MAX rather than a sum (the
        // IME inset already covers the navigation bar). Applied OUTSIDE verticalScroll so
        // the viewport shrinks when the keyboard opens and the focused prompt field can
        // scroll itself clear of it — see the same note in ImageStudioScreen.
        Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).verticalScroll(rememberScrollState())) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, stringResource(R.string.studio_back), tint = MaterialTheme.colorScheme.onBackground) }
                Text(stringResource(R.string.pres_title), style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onBackground)
            }
            Column(Modifier.padding(horizontal = 20.dp)) {
                Box(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(extra.panelSolid)
                        .border(1.dp, extra.borderStrong, RoundedCornerShape(16.dp)).padding(14.dp),
                ) {
                    BasicTextField(
                        value = state.prompt, onValueChange = vm::setPrompt,
                        modifier = Modifier.fillMaxWidth().height(96.dp),
                        // A deck brief is typed in either script whatever the UI locale is, so
                        // the family follows the text (see Type.kt).
                        textStyle = LocalTextStyle.current.copy(
                            color = MaterialTheme.colorScheme.onSurface,
                            fontSize = MaterialTheme.typography.bodyLarge.fontSize,
                            fontFamily = arabicContentFamily(state.prompt),
                        ),
                        cursorBrush = SolidColor(extra.primary),
                        decorationBox = { inner -> if (state.prompt.isEmpty()) Text(stringResource(R.string.pres_prompt_hint), style = MaterialTheme.typography.bodyLarge, color = extra.muted); inner() },
                    )
                }
                Spacer(Modifier.height(16.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.pres_slides), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onBackground, modifier = Modifier.weight(1f))
                    StepButton(Icons.Filled.Remove) { vm.setCount(state.slideCount - 1) }
                    Text("${state.slideCount}", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onSurface, modifier = Modifier.padding(horizontal = 14.dp))
                    StepButton(Icons.Filled.Add) { vm.setCount(state.slideCount + 1) }
                }
                Spacer(Modifier.height(14.dp))
                Row {
                    LangChip(stringResource(R.string.pres_lang_en), state.locale == "en") { vm.setLocale("en") }
                    Spacer(Modifier.width(8.dp))
                    LangChip(stringResource(R.string.pres_lang_ar), state.locale == "ar") { vm.setLocale("ar") }
                }
                Spacer(Modifier.height(20.dp))
                GradientButton(
                    text = if (state.generating) phaseLabel(state.phase) else stringResource(R.string.pres_generate),
                    onClick = { vm.generate() }, enabled = state.prompt.isNotBlank(), loading = state.generating,
                )
                state.error?.let { Spacer(Modifier.height(12.dp)); Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }

                if (state.history.isNotEmpty()) {
                    Spacer(Modifier.height(24.dp))
                    Text(stringResource(R.string.pres_your_decks), style = MaterialTheme.typography.titleSmall, color = extra.muted)
                    Spacer(Modifier.height(8.dp))
                    LazyColumn(Modifier.height(260.dp)) {
                        items(state.history, key = { it.id }) { d ->
                            Row(
                                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).clickable { vm.openDeck(d.id) }.padding(vertical = 12.dp, horizontal = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(Modifier.weight(1f)) {
                                    Text(d.title.ifBlank { stringResource(R.string.pres_untitled_deck) }, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onBackground, maxLines = 1, fontFamily = arabicContentFamily(d.title))
                                    Text(stringResource(R.string.pres_slide_count, d.slideCount), style = MaterialTheme.typography.labelMedium, color = extra.muted)
                                }
                            }
                        }
                    }
                }
                Spacer(Modifier.height(28.dp))
            }
        }
    }
}

@Composable
private fun StepButton(icon: androidx.compose.ui.graphics.vector.ImageVector, onClick: () -> Unit) {
    val extra = PervagansTheme.extra
    Box(Modifier.size(34.dp).clip(RoundedCornerShape(10.dp)).background(extra.surface2).clickable { onClick() }, contentAlignment = Alignment.Center) {
        Icon(icon, null, tint = MaterialTheme.colorScheme.onSurface, modifier = Modifier.size(18.dp))
    }
}

@Composable
private fun LangChip(label: String, selected: Boolean, onClick: () -> Unit) {
    val extra = PervagansTheme.extra
    Text(
        label, style = MaterialTheme.typography.labelLarge, color = if (selected) extra.primary else extra.muted,
        modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(if (selected) extra.primary.copy(alpha = 0.16f) else extra.surface2)
            .border(1.dp, if (selected) extra.primary.copy(alpha = 0.5f) else extra.border, RoundedCornerShape(999.dp))
            .clickable { onClick() }.padding(horizontal = 16.dp, vertical = 9.dp),
    )
}

@Composable
private fun phaseLabel(phase: String): String = when (phase) {
    "structure" -> stringResource(R.string.pres_phase_structure)
    "images" -> stringResource(R.string.pres_phase_images)
    "saving" -> stringResource(R.string.pres_phase_saving)
    else -> stringResource(R.string.pres_phase_generating)
}

@Composable
private fun DeckViewer(deck: Deck, onBack: () -> Unit) {
    val extra = PervagansTheme.extra
    val pager = rememberPagerState(pageCount = { deck.slides.size.coerceAtLeast(1) })
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val arabicDeck = deck.locale == "ar"
    // The viewer is full-bleed under both system bars, so it consumes safeDrawing on the
    // whole column: the bar clears the status bar and the pager's bottom edge clears the
    // navigation bar, which otherwise sat over the last line of every slide.
    Column(
        Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .windowInsetsPadding(WindowInsets.safeDrawing),
    ) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, stringResource(R.string.studio_back), tint = MaterialTheme.colorScheme.onBackground) }
            // A deck's own language is independent of the UI locale, so the title takes its
            // family from the string rather than from the theme ramp (see Type.kt).
            Text(deck.title.ifBlank { stringResource(R.string.pres_deck_fallback) }, style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onBackground, maxLines = 1, fontFamily = arabicContentFamily(deck.title), modifier = Modifier.weight(1f))
            // The deck is AI-generated, so it carries the same reporting affordance as a
            // generated image — Play's policy wants it on the output, not in Settings.
            ReportContentBarButton(
                ReportedContent(
                    kind = ReportKind.PRESENTATION,
                    contentId = deck.id,
                    prompt = deck.prompt.ifBlank { deck.title },
                    reference = deck.id,
                ),
            )
            val exportFailed = stringResource(R.string.pres_export_failed)
            IconButton(onClick = {
                scope.launch {
                    val file = withContext(Dispatchers.IO) { runCatching { DeckPdf.export(context, deck) }.getOrNull() }
                    if (file != null) DeckPdf.share(context, file)
                    else Toast.makeText(context, exportFailed, Toast.LENGTH_SHORT).show()
                }
            }) { Icon(Icons.Filled.IosShare, stringResource(R.string.pres_export_pdf), tint = MaterialTheme.colorScheme.onBackground) }
            Text("${pager.currentPage + 1}/${deck.slides.size}", style = MaterialTheme.typography.labelMedium, color = extra.muted, modifier = Modifier.padding(end = 10.dp))
        }
        HorizontalPager(state = pager, modifier = Modifier.weight(1f).fillMaxWidth()) { page ->
            deck.slides.getOrNull(page)?.let { SlideView(it, arabic = arabicDeck) }
        }
    }
}

/**
 * One slide, rendered in the *deck's* language rather than the app's. [arabic] therefore
 * drives two things: the layout direction, and the type ramp — an Arabic deck opened from
 * an English UI would otherwise be drawn in Geist, which has no Arabic at all. Swapping the
 * whole ramp for the subtree beats tagging each Text with a family because a slide's body
 * mixes Arabic prose with Latin model names and figures, and the bundled Arabic faces carry
 * a full Latin set (see Type.kt); sizes are identical across the two ramps, so nothing moves.
 */
@Composable
private fun SlideView(slide: Slide, arabic: Boolean = false) {
    CompositionLocalProvider(
        LocalLayoutDirection provides if (arabic) LayoutDirection.Rtl else LayoutDirection.Ltr,
    ) {
        if (arabic) {
            MaterialTheme(typography = pervagansTypography(arabic = true)) { SlideViewContent(slide) }
        } else {
            SlideViewContent(slide)
        }
    }
}

@Composable
private fun SlideViewContent(slide: Slide) {
    val extra = PervagansTheme.extra
    Box(
        Modifier.fillMaxSize().padding(16.dp).clip(RoundedCornerShape(20.dp))
            .background(Brush.verticalGradient(listOf(extra.surface2, extra.bg2)))
            .border(1.dp, extra.border, RoundedCornerShape(20.dp)),
    ) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp)) {
            if (slide.label.isNotBlank()) {
                Text(slide.label.uppercase(), style = MaterialTheme.typography.labelMedium, color = extra.primary, fontWeight = FontWeight.SemiBold)
                Spacer(Modifier.height(8.dp))
            }
            if (slide.title.isNotBlank()) {
                Text(slide.title, style = MaterialTheme.typography.headlineMedium, color = MaterialTheme.colorScheme.onSurface)
                Spacer(Modifier.height(10.dp))
            }
            if (slide.subtitle.isNotBlank()) {
                Text(slide.subtitle, style = MaterialTheme.typography.bodyLarge, color = extra.ink2)
                Spacer(Modifier.height(14.dp))
            }
            if (slide.image.isNotBlank()) {
                AsyncImage(model = slide.image, contentDescription = slide.title.ifBlank { stringResource(R.string.pres_slide_image_cd) }, contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxWidth().height(180.dp).clip(RoundedCornerShape(14.dp)).background(extra.bg2))
                Spacer(Modifier.height(14.dp))
            }
            slide.bullets.forEach { b ->
                Row(Modifier.padding(vertical = 5.dp)) {
                    Text("•  ", color = extra.primary, style = MaterialTheme.typography.bodyLarge)
                    Text(b, color = MaterialTheme.colorScheme.onSurface, style = MaterialTheme.typography.bodyLarge)
                }
            }
            if (slide.stats.isNotEmpty()) {
                Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    slide.stats.take(3).forEach { st ->
                        Column(Modifier.weight(1f)) {
                            Text(st.value, style = MaterialTheme.typography.displaySmall, color = extra.primary)
                            Text(st.label, style = MaterialTheme.typography.bodySmall, color = extra.muted)
                        }
                    }
                }
            }
            if (slide.quote.isNotBlank()) {
                Text("“${slide.quote}”", style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.onSurface)
                if (slide.attribution.isNotBlank()) { Spacer(Modifier.height(8.dp)); Text("— ${slide.attribution}", style = MaterialTheme.typography.bodyMedium, color = extra.muted) }
            }
            slide.items.forEach { it2 ->
                Row(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
                    if (it2.emoji.isNotBlank()) { Text(it2.emoji + "  ", style = MaterialTheme.typography.bodyLarge) }
                    Column {
                        if (it2.title.isNotBlank()) Text(it2.title, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurface)
                        if (it2.body.isNotBlank()) Text(it2.body, style = MaterialTheme.typography.bodyMedium, color = extra.ink2)
                    }
                }
            }
            if (slide.col1.isNotEmpty() || slide.col2.isNotEmpty()) {
                Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    Column(Modifier.weight(1f)) {
                        if (slide.col1Title.isNotBlank()) Text(slide.col1Title, style = MaterialTheme.typography.titleSmall, color = extra.primary)
                        slide.col1.forEach { Text("• $it", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurface, modifier = Modifier.padding(vertical = 3.dp)) }
                    }
                    Column(Modifier.weight(1f)) {
                        if (slide.col2Title.isNotBlank()) Text(slide.col2Title, style = MaterialTheme.typography.titleSmall, color = extra.purple)
                        slide.col2.forEach { Text("• $it", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurface, modifier = Modifier.padding(vertical = 3.dp)) }
                    }
                }
            }
            slide.table?.let { tbl ->
                if (tbl.header.isNotEmpty() || tbl.rows.isNotEmpty()) {
                    Spacer(Modifier.height(8.dp))
                    Column(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp))
                            .border(1.dp, extra.border, RoundedCornerShape(12.dp)),
                    ) {
                        if (tbl.header.isNotEmpty()) {
                            Row(Modifier.fillMaxWidth().background(extra.surface2).padding(vertical = 10.dp, horizontal = 12.dp)) {
                                tbl.header.forEach { h ->
                                    Text(h, style = MaterialTheme.typography.labelLarge, color = extra.primary, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                                }
                            }
                        }
                        tbl.rows.forEach { row ->
                            Box(Modifier.fillMaxWidth().height(1.dp).background(extra.border))
                            Row(Modifier.fillMaxWidth().padding(vertical = 10.dp, horizontal = 12.dp)) {
                                row.forEach { cell ->
                                    Text(cell, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurface, modifier = Modifier.weight(1f))
                                }
                            }
                        }
                    }
                    Spacer(Modifier.height(14.dp))
                }
            }
            if (slide.body.isNotBlank() && slide.bullets.isEmpty() && slide.items.isEmpty()) {
                Text(slide.body, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurface)
            }
        }
    }
}
