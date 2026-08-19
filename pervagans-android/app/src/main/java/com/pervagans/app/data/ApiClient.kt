package com.pervagans.app.data

import android.content.Context
import kotlinx.serialization.json.Json
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Response
import java.util.concurrent.TimeUnit

/** Thrown for non-2xx backend/proxy responses. [error] is the server's `error` field when present. */
class ApiException(val status: Int, val error: String?, val mfaRequired: Boolean = false) :
    RuntimeException(error ?: "HTTP $status")

/**
 * Shared HTTP layer for the Pervagans backend. The ONLY public entrypoint is the
 * Next.js proxy at BASE; the Go backend is not directly reachable. Mutating calls
 * must carry `Origin: https://pervagans.com` to pass the proxy's CSRF guard —
 * [OriginInterceptor] adds it. Session is a cookie held by [PersistentCookieJar].
 */
class ApiClient(context: Context) {

    val cookieJar = PersistentCookieJar(context)

    val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = false
        explicitNulls = false
    }

    /** Normal request/response client. */
    val client: OkHttpClient = OkHttpClient.Builder()
        .cookieJar(cookieJar)
        .addInterceptor(OriginInterceptor())
        .connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    /**
     * SSE variant: no read/call timeout so long streams (deep research) don't get cut.
     * pingInterval keeps the socket alive AND surfaces a half-open drop: OkHttp sends a
     * ping every 20s and, if no pong returns, fails the call so a dead socket turns into
     * StreamEvent.Failed instead of a bubble spinning forever.
     */
    val streamClient: OkHttpClient = client.newBuilder()
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .callTimeout(0, TimeUnit.MILLISECONDS)
        .pingInterval(20, TimeUnit.SECONDS)
        .build()

    /** Bounded slow variant for long non-stream calls (image generation). */
    val slowClient: OkHttpClient = client.newBuilder()
        .readTimeout(180, TimeUnit.SECONDS)
        .callTimeout(240, TimeUnit.SECONDS)
        .build()

    /**
     * Emitted when a 401 is observed anywhere; MainActivity collects this and forces sign-out.
     * extraBufferCapacity=1 so [tryEmit] succeeds even with no active collector.
     */
    val sessionExpired = kotlinx.coroutines.flow.MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    /** Clears the session cookie and signals all collectors that the session ended. */
    fun notifySessionExpired() {
        cookieJar.clear()
        sessionExpired.tryEmit(Unit)
    }

    fun url(backendPath: String): String {
        val p = if (backendPath.startsWith("/")) backendPath.substring(1) else backendPath
        return "$BASE/$p"
    }

    private class OriginInterceptor : Interceptor {
        override fun intercept(chain: Interceptor.Chain): Response {
            val req = chain.request()
            if (req.method !in SAFE_METHODS && req.header("Origin") == null) {
                return chain.proceed(req.newBuilder().header("Origin", ORIGIN).build())
            }
            return chain.proceed(req)
        }
    }

    companion object {
        const val ORIGIN = "https://pervagans.com"
        const val BASE = "https://pervagans.com/api/backend"
        private val SAFE_METHODS = setOf("GET", "HEAD", "OPTIONS")
    }
}
