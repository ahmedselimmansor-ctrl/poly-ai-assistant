package com.pervagans.app.util

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import androidx.annotation.StringRes
import com.pervagans.app.R
import java.io.IOException
import java.io.InterruptedIOException
import java.net.SocketTimeoutException
import java.net.UnknownHostException

/**
 * Tells a transport failure apart from a server failure, and names it in the user's language.
 *
 * Before this, a request that never reached the server surfaced OkHttp's own
 * `Throwable.message` — strings like `Unable to resolve host "pervagans.com": No address
 * associated with hostname`. That is English-only (so an Arabic user got English), it is
 * jargon, and it does not tell the user the one thing that matters: the app is fine, the
 * connection is not. A request that shows nothing at all is worse still — it is
 * indistinguishable from a frozen app.
 *
 * `ACCESS_NETWORK_STATE` is declared in the manifest and was previously unused; this is the
 * only thing that reads it. It is a point-in-time query, not a registered callback: no screen
 * in the app reacts to connectivity returning, so a listener would maintain state nothing
 * consumes. What it buys is the split between "you have no network" (the user can act) and
 * "you have network but Pervagans did not answer" (they cannot, and should not be told to
 * check their Wi-Fi).
 */
object NetworkStatus {

    /**
     * True when the device has no validated internet path. `NET_CAPABILITY_VALIDATED` rather
     * than mere connectedness, so a captive-portal Wi-Fi — associated, DNS hijacked, nothing
     * actually reachable — is reported as offline instead of as a server fault.
     */
    fun isOffline(context: Context): Boolean {
        val cm = context.getSystemService(ConnectivityManager::class.java) ?: return false
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return true
        return !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) ||
            !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }

    /**
     * True when [e] is a transport failure, i.e. no HTTP response was ever produced.
     * `InterruptedIOException` (and therefore `SocketTimeoutException`) is an `IOException`,
     * so the single check covers DNS, connect, read-timeout and socket-reset alike. An
     * `ApiException` is deliberately NOT one of these — the server answered, it just
     * answered badly, and its status carries better information than "check your network".
     */
    fun isTransportFailure(e: Throwable): Boolean = e is IOException

    /**
     * The string resource describing [e], or null when [e] is not a transport failure and the
     * caller's own status mapping should handle it. [context] is used only to read
     * connectivity, so any context will do — the resource is resolved by the caller, where the
     * locale is known.
     */
    @StringRes
    fun reasonFor(context: Context, e: Throwable): Int? {
        if (!isTransportFailure(e)) return null
        // Offline is checked first: with no network at all, WHICH socket error surfaced is an
        // implementation detail the user can do nothing with.
        return when {
            isOffline(context) -> R.string.net_error_offline
            e is SocketTimeoutException || e is InterruptedIOException -> R.string.net_error_timeout
            e is UnknownHostException -> R.string.net_error_unreachable
            else -> R.string.net_error_unreachable
        }
    }

    /**
     * [reasonFor], already resolved. [context] must be locale-correct — a composition context,
     * or `getApplication().withAppLocale()` from a ViewModel (see [withAppLocale]).
     */
    fun messageFor(context: Context, e: Throwable): String? =
        reasonFor(context, e)?.let { context.getString(it) }
}
