package com.pervagans.app.ui.chat

import android.app.Application
import android.content.Context
import android.net.Uri
import androidx.annotation.StringRes
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.viewModelScope
import com.pervagans.app.PervagansApp
import com.pervagans.app.R
import com.pervagans.app.data.ApiException
import com.pervagans.app.data.ImageUtils
import com.pervagans.app.data.StreamEvent
import com.pervagans.app.data.model.Chat
import com.pervagans.app.data.model.ChatStreamRequest
import com.pervagans.app.data.model.ModelCatalog
import com.pervagans.app.data.model.SearchResult
import com.pervagans.app.data.model.StreamImage
import com.pervagans.app.data.model.StreamMessage
import com.pervagans.app.util.NetworkStatus
import com.pervagans.app.util.withAppLocale
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

/** A message as shown in the transcript (carries live streaming state). */
data class UiMessage(
    val id: String,
    val role: String,          // "user" | "assistant"
    val content: String = "",  // real message text (may be empty for image-only turns)
    val reasoning: String = "",
    val streaming: Boolean = false,
    /** True once this turn is stored server-side, i.e. dropping it here does NOT remove it. */
    val persisted: Boolean = false,
    val failed: Boolean = false,
    val interrupted: Boolean = false,
    val status: String? = null,
    val imageCount: Int = 0,
    /** UI-only placeholder shown when there is no real text (e.g. an image-only turn). */
    val display: String? = null,
    /** Attachments for this turn, replayed per-turn when rebuilding the transcript. */
    val images: List<StreamImage> = emptyList(),
    /** Web-search grounding surfaced with this message. */
    val searchQuery: String? = null,
    val searchResults: List<SearchResult> = emptyList(),
)

/** An image the user attached but hasn't sent yet. */
data class PendingImage(val id: String, val uri: Uri, val mime: String, val base64: String)

data class ChatUiState(
    val chats: List<Chat> = emptyList(),
    val currentChatId: String? = null,
    val currentTitle: String = "",
    val messages: List<UiMessage> = emptyList(),
    val model: String = ModelCatalog.DEFAULT_ID,
    val plan: String = "free",
    val userEmail: String = "",
    val userName: String = "",
    val input: String = "",
    val sending: Boolean = false,
    val webSearch: Boolean = false,
    val pendingImages: List<PendingImage> = emptyList(),
    val error: String? = null,
    /** Neutral, dismissible note (not a failure): edit/regenerate leaves the old turns stored. */
    val notice: String? = null,
)

class ChatViewModel(
    app: Application,
    private val savedState: SavedStateHandle,
) : AndroidViewModel(app) {

    private val chatRepo = (app as PervagansApp).chatRepo
    private val authRepo = (app as PervagansApp).authRepo

    // Restore the composer draft and open-chat id persisted before process death.
    private val restoredInput: String = savedState[KEY_INPUT] ?: ""
    private val restoredChatId: String? = savedState[KEY_CHAT_ID]

    private val _state = MutableStateFlow(
        ChatUiState(input = restoredInput, currentChatId = restoredChatId),
    )
    val state: StateFlow<ChatUiState> = _state.asStateFlow()

    /**
     * One-shot outcome notices for drawer actions, as string resources.
     *
     * A [Channel] and NOT a field on [ChatUiState]: a value parked in state is re-read by
     * every recomposition and by the re-subscribe that follows a configuration change, so the
     * same "Chat deleted" would fire again on rotation, and again on the next collect. A
     * channel item is consumed exactly once, which is also what makes the collector in
     * ChatRoute safe to leave in a `LaunchedEffect`.
     *
     * The resource is resolved by the collector, in composition, so it picks up the in-app
     * language rather than the device one.
     */
    private val _notifications = Channel<Int>(Channel.BUFFERED)
    val notifications: Flow<Int> = _notifications.receiveAsFlow()

    private fun notify(@StringRes res: Int) {
        _notifications.trySend(res)
    }

    private var streamJob: Job? = null
    private var openJob: Job? = null
    // (8) The pre-stream coroutine (createChat/persist window) so Stop can cancel it before streamJob exists.
    private var sendJob: Job? = null

    /**
     * Session cache of attachment bytes, keyed by user-message id. Lets the transcript drop the heavy
     * base64 right after persist (so the whole message list isn't holding image data for the session)
     * while edit/regenerate can still replay each turn's images.
     */
    private val imageCache = mutableMapOf<String, List<StreamImage>>()

    init {
        refreshChats()
        loadAccount()
        // Re-hydrate the transcript for the chat that was open before process death.
        restoredChatId?.let { openChat(it) }
        // Persist the composer draft + open-chat id on every change (covers all mutation sites).
        viewModelScope.launch {
            _state
                .map { it.input to it.currentChatId }
                .distinctUntilChanged()
                .collect { (input, chatId) ->
                    savedState[KEY_INPUT] = input
                    savedState[KEY_CHAT_ID] = chatId
                }
        }
    }

    private fun loadAccount() {
        viewModelScope.launch {
            runCatching { authRepo.me() }.getOrNull()?.let { u ->
                _state.update { it.copy(plan = u.plan, userEmail = u.email, userName = u.displayName) }
            }
        }
    }

    fun setInput(text: String) { _state.update { it.copy(input = text) } }
    fun appendInput(text: String) { _state.update { it.copy(input = (it.input.trim() + " " + text).trim()) } }
    fun setModel(id: String) { _state.update { it.copy(model = id) } }
    fun toggleWebSearch() { _state.update { it.copy(webSearch = !it.webSearch) } }
    fun dismissError() { _state.update { it.copy(error = null) } }
    fun dismissNotice() { _state.update { it.copy(notice = null) } }

    fun newChat() {
        stop()
        _state.update {
            it.copy(currentChatId = null, currentTitle = "", messages = emptyList(), input = "", pendingImages = emptyList(), error = null, notice = null)
        }
    }

    fun stop() {
        // (8) Cancel the pre-stream turn too — otherwise Stop is a no-op during createChat/persist.
        sendJob?.cancel()
        sendJob = null
        streamJob?.cancel()
        streamJob = null
    }

    /**
     * Contract (C): nothing from a previous account may survive a session change. This ViewModel is
     * scoped to the session (MainActivity.SessionScope), so a session change destroys it outright
     * — no reset() to call and no screen left to remember calling it. The one thing that outlives
     * the instance is the SavedStateHandle (it is keyed on the class in the Activity's saved state),
     * so wipe the draft and open-chat id here or the next account would restore them.
     *
     * Safe for process death: onCleared does not run when the process is killed, and when the
     * Activity is genuinely finishing its saved state is discarded anyway.
     */
    override fun onCleared() {
        savedState[KEY_INPUT] = ""
        savedState.remove<String>(KEY_CHAT_ID)
    }

    fun refreshChats() {
        viewModelScope.launch {
            runCatching { chatRepo.listChats() }.getOrNull()?.let { list ->
                _state.update { it.copy(chats = list) }
            }
        }
    }

    fun openChat(chatId: String) {
        stop()
        openJob?.cancel()
        _state.update { it.copy(currentChatId = chatId, messages = emptyList(), sending = false, error = null, notice = null) }
        openJob = viewModelScope.launch {
            try {
                val msgs = chatRepo.getMessages(chatId)
                if (_state.value.currentChatId != chatId) return@launch
                val ui = msgs
                    .filter { it.role == "user" || it.role == "assistant" }
                    .map { srv ->
                        if (srv.role == "user") {
                            // Recover the attachment count from the invisible suffix so an image-only
                            // turn reopens as a visible "🖼️ …" bubble instead of an empty/orphaned one.
                            val (visible, count) = decodeImages(srv.content)
                            UiMessage(
                                id = srv.id,
                                role = srv.role,
                                content = visible,
                                imageCount = count,
                                display = if (visible.isBlank() && count > 0) imageLabel(count) else null,
                                persisted = true,
                            )
                        } else {
                            UiMessage(id = srv.id, role = srv.role, content = srv.content, persisted = true)
                        }
                    }
                val title = _state.value.chats.firstOrNull { it.id == chatId }?.title.orEmpty()
                _state.update { it.copy(messages = ui, currentTitle = title) }
            } catch (e: Exception) {
                if (_state.value.currentChatId != chatId) return@launch
                _state.update { it.copy(error = errorFor(e)) }
            }
        }
    }

    /**
     * Deletes a chat and says whether the server agreed.
     *
     * The row vanishing from the drawer is already feedback that *something* happened, so the
     * confirmation earns its place by adding the part the list cannot show: that the delete
     * reached the server and will still be gone on the next device. The failure branch is the
     * one that was genuinely broken — [refreshChats] re-lists from the server, so a delete
     * that failed made the row silently reappear a moment later with no explanation at all,
     * which reads as the app undoing the user's action by itself.
     *
     * No Undo is offered. `chats.handleDelete` is a soft delete (it stamps `deleted_at`), but
     * no route clears the stamp again, so an Undo button would be a button that cannot work.
     *
     * The local screen is cleared only after a confirmed delete: closing the open chat for a
     * delete the server refused would leave the user staring at an empty transcript for a
     * conversation that still exists.
     */
    fun deleteChat(chatId: String) {
        viewModelScope.launch {
            // Not runCatching: that would swallow a CancellationException (the session
            // changing, which clears this scope) and report it to the user as "couldn't
            // delete that chat" while the request may well have succeeded.
            val ok = try {
                chatRepo.delete(chatId)
                true
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (_: Exception) {
                false
            }
            if (ok && _state.value.currentChatId == chatId) newChat()
            refreshChats()
            notify(if (ok) R.string.chat_deleted else R.string.chat_delete_failed)
        }
    }

    /**
     * A successful rename shows up as the new title in the row and the top bar, so it says
     * itself. A failed one used to be invisible: the refresh below quietly restored the old
     * title and the user was left thinking they had mistyped.
     */
    fun renameChat(chatId: String, title: String) {
        viewModelScope.launch {
            // See deleteChat for why this is not runCatching.
            val ok = try {
                chatRepo.rename(chatId, title)
                true
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (_: Exception) {
                false
            }
            refreshChats()
            if (ok && _state.value.currentChatId == chatId) _state.update { it.copy(currentTitle = title) }
            if (!ok) notify(R.string.chat_rename_failed)
        }
    }

    // ---- images ----

    fun attachImage(uri: Uri) {
        viewModelScope.launch {
            val processed = withContext(Dispatchers.IO) { ImageUtils.process(getApplication<Application>(), uri) } ?: run {
                _state.update { it.copy(error = ctx().getString(R.string.chat_error_image_unreadable)) }
                return@launch
            }
            _state.update {
                it.copy(pendingImages = it.pendingImages + PendingImage(newId(), uri, processed.mime, processed.base64))
            }
        }
    }

    fun removeImage(id: String) {
        _state.update { it.copy(pendingImages = it.pendingImages.filterNot { p -> p.id == id }) }
    }

    // ---- message actions ----

    fun editUser(messageId: String) {
        stop()
        val msgs = _state.value.messages
        val idx = msgs.indexOfFirst { it.id == messageId }
        if (idx < 0) return
        val src = msgs[idx]
        // Repopulate the composer with this turn's attachments so editing doesn't silently drop them.
        val restored = (imageCache[src.id] ?: src.images)
            .filter { it.data.isNotBlank() }
            .map { PendingImage(newId(), Uri.EMPTY, it.mime, it.data) }
        _state.update {
            it.copy(
                messages = msgs.subList(0, idx).toList(),
                input = src.content,
                pendingImages = restored,
                sending = false,
                notice = historyKeptNotice(msgs.subList(idx, msgs.size)),
            )
        }
    }

    fun regenerate() {
        if (_state.value.sending) return
        val chatId = _state.value.currentChatId ?: return
        val msgs = _state.value.messages
        val lastAssistant = msgs.indexOfLast { it.role == "assistant" }
        if (lastAssistant < 0) return
        val before = msgs.subList(0, lastAssistant).toList()
        val transcript = buildTranscript(before)
        if (transcript.isEmpty()) return
        val assistantId = newId()
        _state.update {
            it.copy(
                messages = before + UiMessage(assistantId, "assistant", streaming = true),
                notice = historyKeptNotice(msgs.subList(lastAssistant, msgs.size)),
            )
        }
        startStream(chatId, transcript, assistantId)
    }

    /**
     * Edit and regenerate drop turns from the transcript in memory only. The backend exposes no
     * delete for a message (chats.go registers GET/POST/PATCH on /api/chats and DELETE only for a
     * whole chat), so any dropped turn that was already stored stays stored and reappears when the
     * chat is reopened. Say so instead of letting the transcript imply the turn is gone; a turn
     * that never reached the server (a failed stream) is silently dropped, as it truly is gone.
     */
    private fun historyKeptNotice(dropped: List<UiMessage>): String? =
        if (dropped.any { it.persisted }) ctx().getString(R.string.chat_history_kept) else null

    // ---- send ----

    fun send() {
        val text = _state.value.input.trim()
        val images = _state.value.pendingImages
        if ((text.isEmpty() && images.isEmpty()) || _state.value.sending) return
        val model = _state.value.model
        // (2) Claim the turn synchronously so a rapid second tap is rejected by the `sending` guard.
        _state.update { it.copy(sending = true, input = "", pendingImages = emptyList(), error = null) }

        // (8) Track the pre-stream coroutine so Stop can cancel it during the createChat/persist window.
        sendJob = viewModelScope.launch {
            try {
                var chatId = _state.value.currentChatId
                if (chatId == null) {
                    chatId = try {
                        // Persisted server-side and shown in the drawer, so it has to be in the
                        // user's language — an image-only first turn used to name every chat
                        // "New chat" in English regardless of locale.
                        val titleSeed = text.ifBlank { ctx().getString(R.string.chat_new_chat) }
                        val c = chatRepo.createChat(model, title = titleSeed.take(48))
                        _state.update { it.copy(currentChatId = c.id, currentTitle = c.title.ifBlank { titleSeed.take(48) }) }
                        c.id
                    } catch (e: kotlinx.coroutines.CancellationException) {
                        throw e // (8) let a Stop-triggered cancel reach the outer handler, not the error path.
                    } catch (e: Exception) {
                        _state.update { it.copy(error = errorFor(e), input = text, pendingImages = images, sending = false) }
                        return@launch
                    }
                    refreshChats()
                }
                val cid = chatId

                val streamImages = images.map { StreamImage(it.mime, it.base64) }
                val userMsg = UiMessage(
                    id = newId(),
                    role = "user",
                    content = text,
                    imageCount = images.size,
                    display = if (text.isBlank() && images.isNotEmpty()) imageLabel(images.size) else null,
                    images = streamImages,
                )
                val assistantId = newId()
                _state.update {
                    it.copy(messages = it.messages + userMsg + UiMessage(assistantId, "assistant", streaming = true))
                }

                // (4) Persist the user turn BEFORE opening the stream; on failure roll back and bail.
                // Encode the attachment count into an invisible suffix so an image-only turn never
                // persists empty content (which would reopen as an invisible, orphaned bubble).
                try {
                    chatRepo.persistMessage(cid, "user", encodeImages(text, images.size))
                } catch (e: kotlinx.coroutines.CancellationException) {
                    throw e // (8) let a Stop-triggered cancel reach the outer handler, not the error path.
                } catch (e: Exception) {
                    _state.update {
                        it.copy(
                            messages = it.messages.filterNot { m -> m.id == userMsg.id || m.id == assistantId },
                            input = text,
                            pendingImages = images,
                            sending = false,
                            error = errorFor(e),
                        )
                    }
                    return@launch
                }
                updateMessage(userMsg.id) { it.copy(persisted = true) }

                // Build the transcript while the base64 is still on the turn (the model needs the bytes)…
                val transcript = buildTranscript(_state.value.messages)
                // …then move the bytes into the session cache and drop them from the transcript so the
                // message list isn't carrying full base64 for every attachment for the rest of the session.
                if (streamImages.isNotEmpty()) {
                    imageCache[userMsg.id] = streamImages
                    _state.update { s ->
                        s.copy(messages = s.messages.map { if (it.id == userMsg.id) it.copy(images = emptyList()) else it })
                    }
                }
                startStream(cid, transcript, assistantId)
            } catch (e: kotlinx.coroutines.CancellationException) {
                // (8) Stop pressed during the pre-stream window — release the composer guard, then propagate.
                _state.update { it.copy(sending = false) }
                throw e
            }
        }
    }

    /** Turns the visible transcript into the wire format, replaying each turn's own images. */
    private fun buildTranscript(msgs: List<UiMessage>): List<StreamMessage> {
        return msgs
            .filter { it.role == "user" || (it.role == "assistant" && it.content.isNotBlank() && !it.failed) }
            .map { m ->
                val attach = when {
                    m.role != "user" -> null
                    m.images.isNotEmpty() -> m.images          // bytes still on the turn (freshly composed)
                    else -> imageCache[m.id]?.takeIf { it.isNotEmpty() } // dropped after persist → replay from cache
                }
                StreamMessage(m.role, m.content, attach)
            }
    }

    private fun startStream(chatId: String, transcript: List<StreamMessage>, assistantId: String) {
        val model = _state.value.model
        val webSearch = _state.value.webSearch
        _state.update { it.copy(sending = true, error = null) }
        val answer = StringBuilder()
        val thinking = StringBuilder()
        // (1) Track failure so a partial/failed stream is never persisted as a successful message.
        var failed = false
        // (3) never leave a previous stream running.
        streamJob?.cancel()
        streamJob = viewModelScope.launch {
            // (9) Coalesce token deltas onto a ~50ms tick instead of pushing state per token.
            var dirty = false
            var reasoningDirty = false
            val flusher = launch {
                while (isActive) {
                    delay(50)
                    if (dirty || reasoningDirty) {
                        val answerSnap = if (dirty) answer.toString() else null
                        val reasoningSnap = if (reasoningDirty) thinking.toString() else null
                        dirty = false
                        reasoningDirty = false
                        // Fold answer + reasoning into a single state write per tick (one list copy).
                        updateMessage(assistantId) {
                            it.copy(
                                content = answerSnap ?: it.content,
                                status = if (answerSnap != null) null else it.status,
                                reasoning = reasoningSnap ?: it.reasoning,
                            )
                        }
                    }
                }
            }
            try {
                chatRepo.stream(
                    ChatStreamRequest(model = model, messages = transcript, enableWebSearch = webSearch),
                ).collect { ev ->
                    when (ev) {
                        is StreamEvent.Delta -> {
                            answer.append(ev.text)
                            dirty = true
                        }
                        is StreamEvent.Reasoning -> {
                            // (3) coalesce reasoning through the flusher too, instead of a write per token.
                            thinking.append(ev.text)
                            reasoningDirty = true
                        }
                        is StreamEvent.Status ->
                            updateMessage(assistantId) { it.copy(status = statusLabel(ev.phase, ev.warning)) }
                        is StreamEvent.Content -> {
                            answer.setLength(0)
                            answer.append(ev.content)
                            dirty = false
                            updateMessage(assistantId) { it.copy(content = ev.content, status = null) }
                        }
                        is StreamEvent.Search ->
                            updateMessage(assistantId) {
                                it.copy(searchQuery = ev.query, searchResults = ev.results)
                            }
                        is StreamEvent.Sources ->
                            updateMessage(assistantId) { it.copy(searchResults = ev.results) }
                        is StreamEvent.Citations -> Unit
                        is StreamEvent.Failed -> {
                            failed = true
                            if (ev.status == 401) {
                                (getApplication() as PervagansApp).api.notifySessionExpired()
                            }
                            // A null status means the SSE never got an HTTP response at all, so
                            // ev.message is OkHttp's own English text ("Unable to resolve host…").
                            // That is the offline case and it has to be named as one, not folded
                            // into a generic server error.
                            val msg = if (ev.status == null) transportFailure()
                            else friendly(ApiException(ev.status, ev.message))
                            updateMessage(assistantId) {
                                it.copy(
                                    failed = true,
                                    streaming = false,
                                    content = if (it.content.isBlank()) msg else it.content,
                                )
                            }
                        }
                        StreamEvent.Done -> Unit
                    }
                }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e // a user-initiated stop — handled as an interruption in `finally`.
            } catch (e: Exception) {
                failed = true
                if (e is ApiException && e.status == 401) {
                    (getApplication() as PervagansApp).api.notifySessionExpired()
                }
                val msg = friendly(e)
                updateMessage(assistantId) {
                    it.copy(failed = true, streaming = false, content = if (it.content.isBlank()) msg else it.content)
                }
            } finally {
                flusher.cancel()
                // (8) A user-initiated stop leaves the job cancelling here — mark the turn interrupted.
                val wasCancelled = !isActive
                val finalText = answer.toString()
                val finalReasoning = thinking.toString()
                updateMessage(assistantId) { m ->
                    m.copy(
                        content = if (finalText.isNotBlank()) finalText else m.content,
                        // (3) flush any reasoning still buffered on the last tick.
                        reasoning = if (finalReasoning.isNotBlank()) finalReasoning else m.reasoning,
                        streaming = false,
                        interrupted = if (wasCancelled && !m.failed) true else m.interrupted,
                    )
                }
                _state.update { it.copy(sending = false) }
                // (1) Persist only a fully-succeeded answer; a failed stream's partial text is never
                // written back, so it can't re-render as a successful message on reopen.
                if (!failed && finalText.isNotBlank()) {
                    withContext(NonCancellable) {
                        runCatching { chatRepo.persistMessage(chatId, "assistant", finalText) }
                            // Only a turn the server accepted is one that edit/regenerate can't
                            // actually remove — that is what the history note is keyed on.
                            .onSuccess { updateMessage(assistantId) { m -> m.copy(persisted = true) } }
                    }
                }
            }
        }
    }

    private fun updateMessage(id: String, transform: (UiMessage) -> UiMessage) {
        _state.update { s ->
            val idx = s.messages.indexOfFirst { it.id == id }
            if (idx < 0) return@update s
            // Transform only the changed element (skip a per-message lambda over the whole list each tick).
            val updated = s.messages.toMutableList()
            updated[idx] = transform(updated[idx])
            s.copy(messages = updated)
        }
    }

    private fun imageLabel(count: Int): String =
        ctx().resources.getQuantityString(R.plurals.chat_image_only, count, count)

    /**
     * Appends an invisible zero-width suffix encoding [count] attachments so a persisted turn keeps its
     * image count without polluting the visible text — and an image-only turn never persists as empty.
     */
    private fun encodeImages(text: String, count: Int): String =
        if (count <= 0) text else text + IMG_SENTINEL + IMG_UNIT.repeat(count) + IMG_SENTINEL

    /** Inverse of [encodeImages]: returns the visible text and the recovered attachment count. */
    private fun decodeImages(content: String): Pair<String, Int> {
        val m = IMG_MARKER.find(content) ?: return content to 0
        return content.substring(0, m.range.first) to m.groupValues[1].length
    }

    private fun statusLabel(phase: String, warning: String?): String? = when (phase) {
        "searching" -> ctx().getString(R.string.chat_status_searching)
        "retrieval" -> ctx().getString(R.string.chat_status_reading_files)
        "reasoning" -> ctx().getString(R.string.chat_status_thinking)
        // `warning` is the backend's own English prose for the no-results case. Dropped in
        // favour of our own string: the phase already says everything the user can act on.
        "no_web_results" -> ctx().getString(R.string.chat_status_no_web_results)
        else -> null
    }

    /** Notifies on a 401 (returning null so nothing is rendered) or maps to a friendly message. */
    private fun errorFor(e: Throwable): String? {
        if (e is ApiException && e.status == 401) {
            (getApplication() as PervagansApp).api.notifySessionExpired()
            return null
        }
        return friendly(e)
    }

    /**
     * Every message the transcript can show for a failure, in the user's language.
     *
     * `ApiException.error` is deliberately no longer surfaced. It is written by the Go backend
     * and the backend has exactly one language, so echoing it made an Arabic user's failed
     * turn read in English; the statuses we can map carry more useful copy than the raw text
     * did anyway, and everything else falls back to a translated generic.
     */
    private fun friendly(e: Throwable): String {
        val c = ctx()
        NetworkStatus.messageFor(c, e)?.let { return it }
        return when {
            e is ApiException && e.status == 402 -> c.getString(R.string.chat_error_plan_or_credits)
            e is ApiException && e.status == 401 -> c.getString(R.string.chat_error_session_expired)
            else -> c.getString(R.string.chat_error_generic)
        }
    }

    /** Copy for a stream that died before any HTTP response — see the StreamEvent.Failed branch. */
    private fun transportFailure(): String {
        val c = ctx()
        return c.getString(
            if (NetworkStatus.isOffline(c)) R.string.net_error_offline else R.string.net_error_unreachable,
        )
    }

    /**
     * A Context that resolves strings in the language picked inside the app. `getApplication()`
     * alone resolves against the DEVICE locale — MainActivity wraps only the Activity — so
     * every message this ViewModel builds has to go through here. See util/AppLocale.kt.
     */
    private fun ctx(): Context = getApplication<Application>().withAppLocale()

    private fun newId(): String = UUID.randomUUID().toString()

    private companion object {
        const val KEY_INPUT = "chat_input_draft"
        const val KEY_CHAT_ID = "chat_current_id"
        // Zero-width markers used to smuggle an attachment count through persisted message content.
        private const val IMG_SENTINEL = "​"          // zero-width space — marker boundary
        private const val IMG_UNIT = "‌"              // zero-width non-joiner — one per attachment
        private val IMG_MARKER = Regex("​(‌*)​$")
    }
}
