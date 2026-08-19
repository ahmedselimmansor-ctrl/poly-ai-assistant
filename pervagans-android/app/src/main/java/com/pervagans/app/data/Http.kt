package com.pervagans.app.data

import com.pervagans.app.data.model.ApiError
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

@PublishedApi
internal val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()

@PublishedApi
internal fun ApiClient.buildError(code: Int, body: String): ApiException {
    var msg: String? = null
    var mfa = false
    try {
        val e = json.decodeFromString<ApiError>(body)
        msg = e.error
        mfa = e.mfaRequired == true
    } catch (_: Exception) {
        // non-JSON error body — leave msg null
    }
    return ApiException(code, msg, mfa)
}

suspend inline fun <reified T> ApiClient.getJson(path: String): T = withContext(Dispatchers.IO) {
    val req = Request.Builder().url(url(path)).get().build()
    client.newCall(req).execute().use { resp ->
        val s = resp.body?.string() ?: ""
        if (!resp.isSuccessful) throw buildError(resp.code, s)
        json.decodeFromString<T>(s)
    }
}

suspend inline fun <reified B, reified T> ApiClient.postJson(path: String, body: B): T =
    withContext(Dispatchers.IO) {
        val rb = json.encodeToString(body).toRequestBody(JSON_MEDIA)
        val req = Request.Builder().url(url(path)).post(rb).build()
        client.newCall(req).execute().use { resp ->
            val s = resp.body?.string() ?: ""
            if (!resp.isSuccessful) throw buildError(resp.code, s)
            json.decodeFromString<T>(s)
        }
    }

suspend inline fun <reified B, reified T> ApiClient.patchJson(path: String, body: B): T =
    withContext(Dispatchers.IO) {
        val rb = json.encodeToString(body).toRequestBody(JSON_MEDIA)
        val req = Request.Builder().url(url(path)).patch(rb).build()
        client.newCall(req).execute().use { resp ->
            val s = resp.body?.string() ?: ""
            if (!resp.isSuccessful) throw buildError(resp.code, s)
            json.decodeFromString<T>(s)
        }
    }

/** POST whose response body we don't need to parse (e.g. logout, persist-message). */
suspend fun ApiClient.postNoParse(path: String, bodyJson: String = "{}") =
    withContext(Dispatchers.IO) {
        val req = Request.Builder().url(url(path)).post(bodyJson.toRequestBody(JSON_MEDIA)).build()
        client.newCall(req).execute().use { resp ->
            val s = resp.body?.string() ?: ""
            if (!resp.isSuccessful) throw buildError(resp.code, s)
        }
    }

/** DELETE (backend returns 204). */
suspend fun ApiClient.deleteNoParse(path: String) = withContext(Dispatchers.IO) {
    val req = Request.Builder().url(url(path)).delete().build()
    client.newCall(req).execute().use { resp ->
        if (!resp.isSuccessful) throw buildError(resp.code, resp.body?.string() ?: "")
    }
}
