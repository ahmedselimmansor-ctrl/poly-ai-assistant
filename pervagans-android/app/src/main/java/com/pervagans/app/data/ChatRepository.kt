package com.pervagans.app.data

import com.pervagans.app.data.model.Chat
import com.pervagans.app.data.model.ChatStreamRequest
import com.pervagans.app.data.model.ContentData
import com.pervagans.app.data.model.CreateChatRequest
import com.pervagans.app.data.model.ErrorData
import com.pervagans.app.data.model.Message
import com.pervagans.app.data.model.RenameChatRequest
import com.pervagans.app.data.model.SearchData
import com.pervagans.app.data.model.SearchResult
import com.pervagans.app.data.model.SendMessageRequest
import com.pervagans.app.data.model.StatusData
import com.pervagans.app.data.model.TextData
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.sse.EventSource
import okhttp3.sse.EventSourceListener
import okhttp3.sse.EventSources

/** One frame from the `/api/chat/stream` SSE. */
sealed interface StreamEvent {
    data class Delta(val text: String) : StreamEvent          // a visible answer token — accumulate
    data class Reasoning(val text: String) : StreamEvent      // thinking token — accumulate separately
    data class Status(val phase: String, val warning: String?) : StreamEvent
    data class Search(val query: String, val results: List<SearchResult>) : StreamEvent
    data class Sources(val results: List<SearchResult>) : StreamEvent   // flat native web-search sources strip
    data class Citations(val raw: String) : StreamEvent                 // numbered [n] citations block (raw JSON)
    data class Content(val content: String, val model: String, val truncated: Boolean) : StreamEvent // final canonical answer
    data class Failed(val message: String, val status: Int? = null, val mfaRequired: Boolean = false) : StreamEvent
    data object Done : StreamEvent
}

class ChatRepository(private val api: ApiClient) {

    suspend fun listChats(): List<Chat> = api.getJson("/api/chats")

    suspend fun createChat(model: String, title: String = ""): Chat =
        api.postJson<CreateChatRequest, Chat>("/api/chats", CreateChatRequest(title = title, model = model))

    suspend fun getMessages(chatId: String): List<Message> =
        api.getJson("/api/chats/$chatId/messages")

    suspend fun persistMessage(
        chatId: String,
        role: String,
        content: String,
        clientMsgId: String? = null,
    ): Message =
        api.postJson<SendMessageRequest, Message>(
            "/api/chats/$chatId/messages",
            SendMessageRequest(role, content, clientMsgId),
        )

    suspend fun rename(chatId: String, title: String): Chat =
        api.patchJson<RenameChatRequest, Chat>("/api/chats/$chatId", RenameChatRequest(title))

    suspend fun delete(chatId: String) = api.deleteNoParse("/api/chats/$chatId")

    /**
     * Opens the SSE stream for one assistant turn. Emits [StreamEvent]s until `done`
     * (or failure). Cancelling collection cancels the HTTP call (client-side stop).
     */
    fun stream(request: ChatStreamRequest): Flow<StreamEvent> = callbackFlow {
        val httpReq = Request.Builder()
            .url(api.url("/api/chat/stream"))
            .header("Accept", "text/event-stream")
            .post(api.json.encodeToString(request).toRequestBody(JSON_MEDIA))
            .build()

        val listener = object : EventSourceListener() {
            override fun onEvent(eventSource: EventSource, id: String?, type: String?, data: String) {
                if (data.isBlank()) return
                try {
                    when (type) {
                        "delta" -> trySend(StreamEvent.Delta(api.json.decodeFromString<TextData>(data).text))
                        "reasoning" -> trySend(StreamEvent.Reasoning(api.json.decodeFromString<TextData>(data).text))
                        "status" -> {
                            val d = api.json.decodeFromString<StatusData>(data)
                            trySend(StreamEvent.Status(d.phase, d.warning))
                        }
                        "search" -> {
                            val d = api.json.decodeFromString<SearchData>(data)
                            trySend(StreamEvent.Search(d.query, d.results))
                        }
                        "content" -> {
                            val d = api.json.decodeFromString<ContentData>(data)
                            trySend(StreamEvent.Content(d.content, d.model, d.truncated))
                        }
                        "sources" -> {
                            val results = api.json.decodeFromString<List<SearchResult>>(data)
                            trySend(StreamEvent.Sources(results))
                        }
                        "citations" -> trySend(StreamEvent.Citations(data))
                        "error" -> trySend(StreamEvent.Failed(api.json.decodeFromString<ErrorData>(data).error))
                        "done" -> {
                            trySend(StreamEvent.Done)
                            close()
                        }
                        else -> Unit // unknown frame type — ignore forward-compatibly
                    }
                } catch (_: Exception) {
                    // skip a malformed frame rather than killing the stream
                }
            }

            override fun onClosed(eventSource: EventSource) {
                trySend(StreamEvent.Done)
                close()
            }

            override fun onFailure(eventSource: EventSource, t: Throwable?, response: Response?) {
                if (t?.message?.contains("canceled", ignoreCase = true) == true) {
                    close()
                    return
                }
                if (response != null) {
                    val body = try {
                        response.body?.string()
                    } catch (_: Exception) {
                        null
                    }
                    val err = api.buildError(response.code, body ?: "")
                    trySend(
                        StreamEvent.Failed(
                            message = err.error ?: "Request failed (${response.code})",
                            status = response.code,
                            mfaRequired = err.mfaRequired,
                        ),
                    )
                } else {
                    trySend(StreamEvent.Failed(t?.message ?: "Connection error"))
                }
                close()
            }
        }

        val es = EventSources.createFactory(api.streamClient).newEventSource(httpReq, listener)
        awaitClose { es.cancel() }
    }
}
