package com.pervagans.app.util

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.core.content.FileProvider
import com.pervagans.app.PervagansApp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream

/**
 * Saves and shares generated media (images/videos) produced by the studios.
 *
 * Media URLs are cookie-authenticated (https://pervagans.com/api/backend/api/media/…),
 * so bytes are always fetched through the app's shared OkHttp client (which carries the
 * session cookie) rather than by a plain download manager. All work runs on [Dispatchers.IO].
 */
object MediaSaver {

    /** Fetch [url] and write it into the gallery under Pictures/Pervagans. Returns the Uri, or null on failure. */
    suspend fun saveImageToGallery(context: Context, url: String, app: PervagansApp): Uri? =
        saveToGallery(
            context, url, app,
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
            "${Environment.DIRECTORY_PICTURES}/Pervagans",
            "image/jpeg",
        )

    /** Fetch [url] and write it into the gallery under Movies/Pervagans. Returns the Uri, or null on failure. */
    suspend fun saveVideoToGallery(context: Context, url: String, app: PervagansApp): Uri? =
        saveToGallery(
            context, url, app,
            MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
            "${Environment.DIRECTORY_MOVIES}/Pervagans",
            "video/mp4",
        )

    /**
     * Download [url] to a private cache file and share it via the app's FileProvider (ACTION_SEND).
     * Downloading first keeps the cookie-authenticated fetch inside the app; the share target only
     * ever sees a granted content:// Uri. Returns true if the chooser was launched.
     */
    suspend fun shareMedia(context: Context, url: String, app: PervagansApp): Boolean =
        withContext(Dispatchers.IO) {
            runCatching {
                val (file, mime) = fetch(url, app) { stream, contentType ->
                    val resolvedMime = contentType ?: guessMime(url)
                    val out = File(context.cacheDir, "pervagans_${System.currentTimeMillis()}.${extFor(resolvedMime, url)}")
                    // Stream the (potentially tens-of-MB) body straight to disk instead of buffering it in RAM.
                    FileOutputStream(out).use { stream.copyTo(it) }
                    out to resolvedMime
                }
                val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
                val send = Intent(Intent.ACTION_SEND).apply {
                    type = mime
                    putExtra(Intent.EXTRA_STREAM, uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                val chooser = Intent.createChooser(send, "Share").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(chooser)
                true
            }.getOrDefault(false)
        }

    // --- internals ---------------------------------------------------------

    private suspend fun saveToGallery(
        context: Context,
        url: String,
        app: PervagansApp,
        collection: Uri,
        relativeDir: String,
        defaultMime: String,
    ): Uri? = withContext(Dispatchers.IO) {
        runCatching {
            fetch(url, app) { stream, contentType ->
                val mime = contentType ?: guessMime(url).ifBlank { defaultMime }
                val name = "pervagans_${System.currentTimeMillis()}.${extFor(mime, url)}"
                val resolver = context.contentResolver
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val values = ContentValues().apply {
                        put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                        put(MediaStore.MediaColumns.MIME_TYPE, mime)
                        put(MediaStore.MediaColumns.RELATIVE_PATH, relativeDir)
                        put(MediaStore.MediaColumns.IS_PENDING, 1)
                    }
                    val uri = resolver.insert(collection, values) ?: return@fetch null
                    try {
                        // Stream the body straight into the gallery entry instead of buffering it in RAM.
                        resolver.openOutputStream(uri)?.use { stream.copyTo(it) } ?: throw IOException("no output stream")
                    } catch (e: Exception) {
                        resolver.delete(uri, null, null)
                        throw e
                    }
                    resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
                    uri
                } else {
                    // Pre-29: MediaStore creates the file for us; no IS_PENDING flow available.
                    val values = ContentValues().apply {
                        put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                        put(MediaStore.MediaColumns.MIME_TYPE, mime)
                    }
                    val uri = resolver.insert(collection, values) ?: return@fetch null
                    resolver.openOutputStream(uri)?.use { stream.copyTo(it) }
                    uri
                }
            }
        }.getOrNull()
    }

    /**
     * Fetch [url] through the cookie-authenticated client and hand [block] the raw body
     * [InputStream] plus the parsed Content-Type. The body is streamed — never buffered
     * into a ByteArray — so tens-of-MB videos don't risk OOM on low-end devices. The
     * response (and stream) is closed as soon as [block] returns.
     */
    private inline fun <T> fetch(
        url: String,
        app: PervagansApp,
        block: (stream: InputStream, contentType: String?) -> T,
    ): T {
        val req = Request.Builder().url(url).get().build()
        app.api.client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw IOException("HTTP ${resp.code}")
            val body = resp.body ?: throw IOException("empty response body")
            val ct = resp.header("Content-Type")?.substringBefore(';')?.trim()?.takeIf { it.isNotBlank() }
            return body.byteStream().use { block(it, ct) }
        }
    }

    private fun guessMime(url: String): String {
        val path = url.substringBefore('?').lowercase()
        return when {
            path.endsWith(".png") -> "image/png"
            path.endsWith(".webp") -> "image/webp"
            path.endsWith(".gif") -> "image/gif"
            path.endsWith(".mp4") -> "video/mp4"
            path.endsWith(".webm") -> "video/webm"
            path.endsWith(".mov") -> "video/quicktime"
            else -> "image/jpeg"
        }
    }

    private fun extFor(mime: String, url: String): String = when (mime) {
        "image/png" -> "png"
        "image/webp" -> "webp"
        "image/gif" -> "gif"
        "image/jpeg" -> "jpg"
        "video/mp4" -> "mp4"
        "video/webm" -> "webm"
        "video/quicktime" -> "mov"
        else -> url.substringBefore('?').substringAfterLast('.', "jpg").takeIf { it.isNotBlank() && it.length <= 4 } ?: "jpg"
    }
}
