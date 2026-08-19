package com.pervagans.app.data

import android.content.Context
import android.net.Uri
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

@Serializable
data class ImageGenRequest(
    val model: String,
    val prompt: String,
    val aspect: String = "1:1",
    val n: Int = 1,
    val feature: String = "image",
    val inputAssetId: String = "",
)

@Serializable
data class ImageGenResponse(val images: List<String> = emptyList(), val requested: Int = 0)

@Serializable
data class UploadResponse(val id: String = "", val url: String = "", val kind: String = "", val name: String = "")

@Serializable
data class MediaItem(
    val id: String = "",
    val url: String = "",
    val kind: String = "",
    val model: String = "",
    val prompt: String = "",
    val feature: String = "",
    val createdAt: String = "",
)

class MediaRepository(private val api: ApiClient) {

    /** Text/image-to-image. SYNCHRONOUS but slow — uses the no-read-timeout client. */
    suspend fun generateImage(
        model: String,
        prompt: String,
        aspect: String,
        feature: String = "image",
        inputAssetId: String = "",
    ): List<String> = withContext(Dispatchers.IO) {
        val body = api.json
            .encodeToString(ImageGenRequest(model, prompt, aspect, 1, feature, inputAssetId))
            .toRequestBody(JSON_MEDIA)
        val req = Request.Builder().url(api.url("/api/generate/image")).post(body).build()
        api.slowClient.newCall(req).execute().use { resp ->
            val s = resp.body?.string() ?: ""
            if (!resp.isSuccessful) throw api.buildError(resp.code, s)
            api.json.decodeFromString<ImageGenResponse>(s).images.map { abs(it) }
        }
    }

    /** Multipart reference-image upload → asset id (for image-to-image). */
    suspend fun uploadImage(context: Context, uri: Uri, feature: String): UploadResponse? =
        withContext(Dispatchers.IO) {
            val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
            if (bytes == null) {
                null
            } else {
                val mime = context.contentResolver.getType(uri) ?: "image/jpeg"
                val ext = mime.substringAfterLast('/', "jpeg").let { if (it.isBlank()) "jpeg" else it }
                val body = MultipartBody.Builder().setType(MultipartBody.FORM)
                    .addFormDataPart("feature", feature)
                    .addFormDataPart("file", "reference.$ext", bytes.toRequestBody(mime.toMediaType()))
                    .build()
                val req = Request.Builder().url(api.url("/api/media/upload")).post(body).build()
                api.client.newCall(req).execute().use { resp ->
                    val s = resp.body?.string() ?: ""
                    if (!resp.isSuccessful) throw api.buildError(resp.code, s)
                    api.json.decodeFromString<UploadResponse>(s).let { it.copy(url = abs(it.url)) }
                }
            }
        }

    suspend fun listMedia(feature: String): List<MediaItem> =
        api.getJson<List<MediaItem>>("/api/media?feature=$feature").map { it.copy(url = abs(it.url)) }

    /**
     * Resolve a server-supplied media path to an absolute URL, and force TLS.
     * The manifest disables cleartext traffic, so any http:// URL is upgraded to
     * https:// before it reaches Coil (which would otherwise fail the cleartext
     * block on API 24-27). Relative paths hang off the https ORIGIN.
     */
    fun abs(path: String): String = when {
        path.isBlank() -> path
        path.startsWith("https://") -> path
        path.startsWith("http://") -> "https://" + path.removePrefix("http://")
        else -> ApiClient.ORIGIN + path
    }

}
