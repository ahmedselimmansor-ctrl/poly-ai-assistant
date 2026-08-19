package com.pervagans.app.ui.chat

import android.app.Activity
import android.content.Intent
import android.speech.RecognizerIntent
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDrawerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.pervagans.app.R
import com.pervagans.app.data.model.ModelCatalog
import com.pervagans.app.ui.components.AuroraBackdrop
import com.pervagans.app.ui.components.GlowingBrandMark
import com.pervagans.app.ui.drawer.DrawerContent
import com.pervagans.app.ui.settings.SettingsScreen
import com.pervagans.app.ui.studio.StudioHost
import com.pervagans.app.ui.theme.PervagansTheme
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class, androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
fun ChatRoute(onLogout: () -> Unit) {
    // Session-scoped: MainActivity's SessionScope swaps the ViewModelStore on a session change,
    // so this is always a ViewModel built for the account that is signed in right now. The old
    // LaunchedEffect(sessionEpoch) { vm.reset() } is gone with it — it also fired on the FIRST
    // composition, wiping a legitimate process-death restore (draft + reopened chat).
    val vm: ChatViewModel = viewModel()
    val state by vm.state.collectAsStateWithLifecycle()
    val drawerState = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    val listState = rememberLazyListState()
    var showModelPicker by remember { mutableStateOf(false) }
    var screen by rememberSaveable { mutableStateOf("chat") }
    val clipboard = LocalClipboardManager.current
    val voicePrompt = stringResource(R.string.chat_voice_prompt)
    val context = LocalContext.current

    // Outcome notices for drawer actions (chat deleted / delete failed / rename failed).
    //
    // A Toast rather than a Snackbar for two reasons: it is what the rest of this app already
    // uses to report the outcome of an action (save to gallery, share, PDF export), and it
    // floats above the navigation drawer's scrim — a SnackbarHost inside this content would be
    // covered by the very sheet the delete was triggered from.
    //
    // Placed ABOVE the sub-screen early-returns so the collector is not disposed when the user
    // opens Settings or a studio, and keyed on Unit with a consume-once Channel behind it, so
    // neither a recomposition nor a configuration change can replay a message.
    LaunchedEffect(Unit) {
        vm.notifications.collect { res ->
            Toast.makeText(context, context.getString(res), Toast.LENGTH_SHORT).show()
        }
    }

    val imagePicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) vm.attachImage(uri)
    }
    val voiceLauncher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            val text = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
            if (!text.isNullOrBlank()) vm.appendInput(text)
        }
    }

    // Is the list currently pinned near the bottom? Derived from layout info so it
    // never keys a LaunchedEffect on the (rapidly changing) streaming content string.
    val atBottom by remember {
        derivedStateOf {
            val info = listState.layoutInfo
            val last = info.visibleItemsInfo.lastOrNull()
            last == null || last.index >= info.totalItemsCount - 1
        }
    }
    var prevCount by remember { mutableStateOf(0) }
    LaunchedEffect(state.messages.size) {
        val count = state.messages.size
        if (count == 0) {
            prevCount = 0
            return@LaunchedEffect
        }
        val last = count - 1
        if (count > prevCount) {
            // A brand-new message was appended → animate down to it.
            prevCount = count
            runCatching { listState.animateScrollToItem(last) }
        } else {
            prevCount = count
        }
        // Follow the streaming last message while the user stays near the bottom.
        // Keyed on content length (Int), not the content string, and only scrolls
        // instantly when already pinned — otherwise it leaves the user's scroll alone.
        snapshotFlow { state.messages.lastOrNull()?.content?.length ?: 0 }
            .collect {
                if (state.sending && atBottom) {
                    runCatching { listState.scrollToItem(count - 1) }
                }
            }
    }

    // System back unwinds sub-screens (settings/studio) instead of exiting the app.
    BackHandler(enabled = screen != "chat") {
        if (drawerState.isOpen) scope.launch { drawerState.close() }
        screen = "chat"
    }

    if (screen == "settings") {
        SettingsScreen(onBack = { screen = "chat" }, onLogout = onLogout)
        return
    }
    if (screen.startsWith("studio:")) {
        StudioHost(id = screen.removePrefix("studio:"), onBack = { screen = "chat" })
        return
    }

    ModalNavigationDrawer(
        drawerState = drawerState,
        drawerContent = {
            DrawerContent(
                chats = state.chats,
                currentChatId = state.currentChatId,
                userEmail = state.userEmail,
                plan = state.plan,
                onNewChat = { scope.launch { drawerState.close() }; vm.newChat() },
                onOpenChat = { scope.launch { drawerState.close() }; vm.openChat(it) },
                onDeleteChat = { vm.deleteChat(it) },
                onRenameChat = { id, title -> vm.renameChat(id, title) },
                onStudio ={ scope.launch { drawerState.close() }; screen = "studio:$it" },
                onSettings = { scope.launch { drawerState.close() }; screen = "settings" },
                onLogout = onLogout,
            )
        },
    ) {
        Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
            Row(
                Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 4.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                IconButton(onClick = { scope.launch { drawerState.open() } }) {
                    Icon(Icons.Filled.Menu, stringResource(R.string.chat_menu), tint = MaterialTheme.colorScheme.onBackground)
                }
                Text(
                    text = state.currentTitle.ifBlank { "Pervagans" },
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onBackground,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                IconButton(onClick = { vm.newChat() }) {
                    Icon(Icons.Outlined.Add, stringResource(R.string.chat_new_chat), tint = MaterialTheme.colorScheme.onBackground)
                }
            }

            Box(Modifier.weight(1f).fillMaxWidth()) {
                if (state.messages.isEmpty()) {
                    EmptyState(name = state.userName, onPick = { vm.setInput(it) })
                } else {
                    MessageList(
                        messages = state.messages,
                        listState = listState,
                        onCopy = { clipboard.setText(AnnotatedString(it)) },
                        onEdit = { vm.editUser(it) },
                        onRegenerate = { vm.regenerate() },
                        onRetry = { vm.regenerate() },
                        modifier = Modifier.fillMaxSize(),
                    )
                }
            }

            // Honest note about what edit/regenerate can and can't do: the backend has no
            // delete-message endpoint, so the turns dropped from the transcript are still in the
            // chat's stored history and come back when it is reopened. Neutral, not an error.
            state.notice?.let { note ->
                Text(
                    note,
                    style = MaterialTheme.typography.bodySmall,
                    color = PervagansTheme.extra.muted,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 4.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(PervagansTheme.extra.panelSolid)
                        .clickable { vm.dismissNotice() }
                        .padding(12.dp),
                )
            }

            state.error?.let { err ->
                val canRetry = state.messages.lastOrNull()?.let { it.role == "assistant" && it.failed } == true
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 4.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(MaterialTheme.colorScheme.error.copy(alpha = 0.14f))
                        .padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        err,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error,
                        modifier = Modifier.weight(1f).clickable { vm.dismissError() },
                    )
                    if (canRetry) {
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = stringResource(R.string.chat_retry),
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.primary,
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .clickable { vm.dismissError(); vm.regenerate() }
                                .padding(horizontal = 10.dp, vertical = 4.dp),
                        )
                    }
                }
            }

            val current = ModelCatalog.byId(state.model)
            Box(
                Modifier
                    .fillMaxWidth()
                    .windowInsetsPadding(WindowInsets.ime.union(WindowInsets.navigationBars))
                    .padding(horizontal = 12.dp, vertical = 8.dp),
            ) {
                Composer(
                    input = state.input,
                    modelName = current?.name ?: state.model,
                    modelBrand = current?.brand ?: "openai",
                    sending = state.sending,
                    webSearch = state.webSearch,
                    pendingImages = state.pendingImages,
                    // Vision guard: without these two the composer announced "Switched to a vision
                    // model" while the switch went to a no-op default and the image was sent to a
                    // model that can't read it.
                    modelId = state.model,
                    onSwitchModel = vm::setModel,
                    onInput = vm::setInput,
                    onSend = vm::send,
                    onStop = vm::stop,
                    onModelClick = { showModelPicker = true },
                    onToggleWeb = vm::toggleWebSearch,
                    onAttach = {
                        imagePicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                    },
                    onRemoveImage = { vm.removeImage(it) },
                    onVoice = {
                        runCatching {
                            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                                .putExtra(RecognizerIntent.EXTRA_PROMPT, voicePrompt)
                            voiceLauncher.launch(intent)
                        }
                    },
                )
            }
        }
    }

    if (showModelPicker) {
        ModelPickerSheet(
            currentModel = state.model,
            plan = state.plan,
            onSelect = { vm.setModel(it); showModelPicker = false },
            onDismiss = { showModelPicker = false },
        )
    }
}

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun EmptyState(name: String, onPick: (String) -> Unit) {
    val extra = PervagansTheme.extra
    val hour = java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY)
    val base = when {
        hour < 5 -> stringResource(R.string.chat_greeting_evening)   // small hours → still "evening"
        hour < 12 -> stringResource(R.string.chat_greeting_morning)
        hour < 18 -> stringResource(R.string.chat_greeting_afternoon)
        else -> stringResource(R.string.chat_greeting_evening)
    }
    val greeting = if (name.isNotBlank()) {
        stringResource(R.string.chat_greeting_named, base, name.trim().split(" ").first())
    } else {
        base
    }
    // (emoji, short label, full prompt injected on tap) — order + copy mirror web.
    val starters = listOf(
        Triple("✍️", stringResource(R.string.chat_starter_email), stringResource(R.string.chat_starter_email_prompt)),
        Triple("💡", stringResource(R.string.chat_starter_brainstorm), stringResource(R.string.chat_starter_brainstorm_prompt)),
        Triple("📚", stringResource(R.string.chat_starter_explain), stringResource(R.string.chat_starter_explain_prompt)),
        Triple("🗺️", stringResource(R.string.chat_starter_trip), stringResource(R.string.chat_starter_trip_prompt)),
    )

    Box(Modifier.fillMaxSize()) {
        AuroraBackdrop()
        Column(
            Modifier.fillMaxSize().padding(horizontal = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            // Brand mark BESIDE the greeting; greeting in Instrument Serif italic at hero scale.
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                GlowingBrandMark(size = 48.dp)
                Text(
                    greeting,
                    style = MaterialTheme.typography.displayLarge.copy(fontStyle = FontStyle.Italic),
                    color = MaterialTheme.colorScheme.onBackground,
                    textAlign = TextAlign.Start,
                )
            }
            Spacer(Modifier.height(8.dp))
            Text(stringResource(R.string.chat_empty_subtitle), style = MaterialTheme.typography.bodyLarge, color = extra.muted)
            Spacer(Modifier.height(32.dp))
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                starters.forEach { (emoji, label, prompt) ->
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        modifier = Modifier
                            .clip(RoundedCornerShape(12.dp))
                            .background(extra.panelSolid)
                            .border(1.dp, extra.borderStrong, RoundedCornerShape(12.dp))
                            .clickable { onPick(prompt) }
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                    ) {
                        Text(emoji, fontSize = 13.5.sp)
                        Text(
                            text = label,
                            style = MaterialTheme.typography.bodyMedium.copy(fontSize = 13.5.sp),
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                    }
                }
            }
        }
    }
}
