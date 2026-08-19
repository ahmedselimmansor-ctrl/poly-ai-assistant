package com.pervagans.app.data.model

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement

// ---------- Core entities ----------

@Serializable
data class User(
    val id: String = "",
    val email: String = "",
    val displayName: String = "",
    val preferredName: String = "",
    val profession: String = "",
    val instructions: String = "",
    val plan: String = "free",
    val isAdmin: Boolean = false,
    val emailVerifiedAt: String? = null,
    val createdAt: String = "",
)

@Serializable
data class UserEnvelope(val user: User)

@Serializable
data class Chat(
    val id: String = "",
    val title: String = "",
    val model: String = "",
    val mode: String = "",
    val feature: String = "",
    val spaceId: String = "",
    val activeLeafId: String = "",
    val createdAt: String = "",
    val updatedAt: String = "",
)

@Serializable
data class Message(
    val id: String = "",
    val chatId: String = "",
    val parentId: String? = null,
    val role: String = "user",
    val content: String = "",
    val citations: JsonElement? = null,
    val meta: JsonElement? = null,
    val createdAt: String = "",
)

// ---------- Request bodies ----------

@Serializable
data class LoginRequest(val email: String, val password: String, val mfaCode: String? = null)

@Serializable
data class SignupRequest(val email: String, val password: String, val displayName: String? = null)

@Serializable
data class GoogleRequest(val idToken: String)

@Serializable
data class CreateChatRequest(
    val title: String = "",
    val model: String = "",
    val mode: String = "",
    val feature: String = "",
    val spaceId: String = "",
)

@Serializable
data class SendMessageRequest(
    val role: String,
    val content: String,
    val clientMsgId: String? = null,
    val parentId: String? = null,
)

@Serializable
data class RenameChatRequest(val title: String)

// ---------- Streaming request ----------

@Serializable
data class StreamImage(val mime: String, val data: String)

@Serializable
data class StreamMessage(
    val role: String,
    val content: String,
    val images: List<StreamImage>? = null,
)

@Serializable
data class ChatStreamRequest(
    val model: String,
    val mode: String = "",
    val locale: String = "en",
    val messages: List<StreamMessage>,
    val enableWebSearch: Boolean = false,
    val deepResearch: Boolean = false,
)

// ---------- SSE event payloads ----------

@Serializable
data class TextData(val text: String = "")

@Serializable
data class StatusData(val phase: String = "", val warning: String? = null)

@Serializable
data class DoneData(val done: Boolean = false)

@Serializable
data class ErrorData(val error: String = "")

@Serializable
data class ContentData(
    val provider: String = "",
    val model: String = "",
    val content: String = "",
    val truncated: Boolean = false,
)

@Serializable
data class SearchResult(val title: String = "", val url: String = "")

@Serializable
data class SearchData(val query: String = "", val results: List<SearchResult> = emptyList())

// ---------- Account / usage ----------

@Serializable
data class UsageSummary(val plan: String = "", val used: Int = 0, val limit: Int = 0, val remaining: Int = 0)

@Serializable
data class ApiError(val error: String? = null, val mfaRequired: Boolean? = null)
