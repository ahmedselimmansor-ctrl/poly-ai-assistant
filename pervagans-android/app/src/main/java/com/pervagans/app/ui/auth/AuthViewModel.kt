package com.pervagans.app.ui.auth

import android.app.Application
import android.content.Context
import androidx.annotation.StringRes
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.pervagans.app.PervagansApp
import com.pervagans.app.R
import com.pervagans.app.data.ApiException
import com.pervagans.app.data.GoogleResult
import com.pervagans.app.data.model.User
import com.pervagans.app.data.signInWithGoogle
import com.pervagans.app.util.NetworkStatus
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class AuthPhase { Checking, NeedsAuth, Authed }
enum class AuthMode { Login, Signup }

data class AuthState(
    val phase: AuthPhase = AuthPhase.Checking,
    val user: User? = null,
    val mode: AuthMode = AuthMode.Login,
    val submitting: Boolean = false,
    /**
     * A resource id, never a String. Same reason as DeleteAccountUiState.error: this is
     * user-visible copy and the app ships EN and AR, so it has to be resolved against the
     * composition's configuration rather than baked here. It used to be a String built from
     * English literals and from the Go backend's own `error` field — the backend replies in
     * English only, so the sign-in screen, the one screen an Arabic user cannot get past,
     * was the most reliably English-speaking surface in the app.
     */
    @StringRes val error: Int? = null,
    /**
     * Set when a 401 observed anywhere forced a sign-out (see [forceSignOut]). Distinct from
     * [error] because it is not a failure of anything the user just did: it explains why they
     * are looking at the sign-in screen at all. Cleared as soon as they act.
     */
    val sessionExpired: Boolean = false,
    val mfaRequired: Boolean = false,
    val googleEnabled: Boolean = false,
    /**
     * Session identity. Bumped on every successful authentication AND on every sign-out, and never
     * reset — it is what MainActivity's SessionScope keys the account-scoped ViewModel store on, so
     * a repeated value would hand the next account the previous account's ViewModels.
     */
    val sessionEpoch: Int = 0,
)

class AuthViewModel(app: Application) : AndroidViewModel(app) {

    private val repo = (app as PervagansApp).authRepo
    private val api = (app as PervagansApp).api

    private val _state = MutableStateFlow(AuthState())
    val state: StateFlow<AuthState> = _state.asStateFlow()

    /**
     * Last-known Google OAuth client id. Seeded synchronously from the on-device
     * cache so a transient config-fetch failure never hides "Continue with Google"
     * for the whole session.
     */
    private var googleClientId: String = cachedGoogleClientId()

    init {
        checkSession()
        _state.update { it.copy(googleEnabled = googleClientId.isNotBlank()) }
        loadGoogleClientId()
    }

    /**
     * Fetch the Google client id with bounded exponential backoff. A blank result
     * (network blip / server hiccup) is retried instead of silently swallowed, and
     * a good value is persisted for next launch.
     */
    private fun loadGoogleClientId() {
        viewModelScope.launch {
            var delayMs = 500L
            repeat(5) { attempt ->
                val id = repo.googleClientId()
                if (id.isNotBlank()) {
                    googleClientId = id
                    persistGoogleClientId(id)
                    _state.update { it.copy(googleEnabled = true) }
                    return@launch
                }
                if (attempt < 4) {
                    delay(delayMs)
                    delayMs = (delayMs * 2).coerceAtMost(8_000L)
                }
            }
        }
    }

    private fun cachedGoogleClientId(): String =
        getApplication<Application>()
            .getSharedPreferences(GOOGLE_PREFS, Context.MODE_PRIVATE)
            .getString(KEY_GOOGLE_CLIENT_ID, "") ?: ""

    private fun persistGoogleClientId(id: String) {
        getApplication<Application>()
            .getSharedPreferences(GOOGLE_PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_GOOGLE_CLIENT_ID, id)
            .apply()
    }

    private fun checkSession() {
        viewModelScope.launch {
            if (!repo.hasSession()) {
                _state.update { it.copy(phase = AuthPhase.NeedsAuth) }
                return@launch
            }
            try {
                val u = repo.me()
                _state.update {
                    it.copy(phase = AuthPhase.Authed, user = u, sessionEpoch = it.sessionEpoch + 1)
                }
            } catch (e: ApiException) {
                if (e.status == 401) {
                    // session genuinely invalid → sign out
                    repo.logout()
                    _state.update { it.copy(phase = AuthPhase.NeedsAuth) }
                } else {
                    // server hiccup, but the session cookie is still valid → proceed
                    _state.update {
                        it.copy(phase = AuthPhase.Authed, sessionEpoch = it.sessionEpoch + 1)
                    }
                }
            } catch (_: Exception) {
                // network blip — never destroy a valid session; proceed optimistically
                _state.update {
                    it.copy(phase = AuthPhase.Authed, sessionEpoch = it.sessionEpoch + 1)
                }
            }
        }
    }

    fun setMode(mode: AuthMode) {
        _state.update { it.copy(mode = mode, error = null, sessionExpired = false, mfaRequired = false) }
    }

    fun submit(email: String, password: String, displayName: String, mfaCode: String) {
        if (_state.value.submitting) return
        val mode = _state.value.mode
        _state.update { it.copy(submitting = true, error = null, sessionExpired = false) }
        viewModelScope.launch {
            try {
                val u = if (mode == AuthMode.Login) {
                    repo.login(email, password, mfaCode.ifBlank { null })
                } else {
                    repo.signup(email, password, displayName)
                }
                // Success needs no announcement of its own: the whole screen is replaced by
                // the chat surface, which greets the user by name. A toast on top of that is
                // the same event reported twice.
                _state.update {
                    it.copy(
                        phase = AuthPhase.Authed,
                        user = u,
                        submitting = false,
                        mfaRequired = false,
                        error = null,
                        sessionEpoch = it.sessionEpoch + 1,
                    )
                }
            } catch (e: ApiException) {
                if (e.mfaRequired) {
                    // First 401 with mfaRequired and no code is the GATE, not a failure — it is
                    // how the server asks for the second factor, so it stays silent and just
                    // reveals the field. Only a code that was actually submitted and rejected
                    // is an error the user needs to read.
                    _state.update {
                        it.copy(
                            submitting = false,
                            mfaRequired = true,
                            error = if (mfaCode.isNotBlank()) errorFor(e, mode) else null,
                        )
                    }
                } else {
                    _state.update { it.copy(submitting = false, error = errorFor(e, mode)) }
                }
            } catch (e: Exception) {
                _state.update { it.copy(submitting = false, error = errorFor(e, mode)) }
            }
        }
    }

    /**
     * Maps a failure to copy that says which failure it was. Every branch is a resource id,
     * so nothing the Go backend wrote in English can reach the screen.
     *
     * The 400 branches sniff the server's own message rather than displaying it — the same
     * technique `friendlyMediaError` uses to split the two 402 sub-cases. The three signup
     * 400s (`invalid signup request`, the password rule, `invalid email`) are indistinguishable
     * by status alone, and the first of them is deliberately opaque server-side to block
     * account enumeration (auth.statusFor), so the fallback copy must stay opaque too.
     */
    @StringRes
    private fun errorFor(e: Throwable, mode: AuthMode): Int {
        val fallback =
            if (mode == AuthMode.Login) R.string.auth_error_login_failed else R.string.auth_error_signup_failed
        NetworkStatus.reasonFor(getApplication(), e)?.let { return it }
        val api = e as? ApiException ?: return fallback
        val raw = api.error.orEmpty().lowercase()
        return when {
            // A rejected second factor is a 401 carrying mfaRequired; a wrong password is a
            // 401 without it. Same status, different thing to do about it.
            api.status == 401 && api.mfaRequired -> R.string.auth_error_mfa_invalid
            api.status == 401 -> R.string.auth_error_invalid_credentials
            api.status == 429 && api.mfaRequired -> R.string.auth_error_mfa_locked
            api.status == 429 -> R.string.auth_error_rate_limited
            api.status >= 500 -> R.string.auth_error_server
            api.status == 400 && raw.contains("password") -> R.string.auth_error_weak_password
            api.status == 400 && raw.contains("email") -> R.string.auth_error_invalid_email
            api.status == 400 -> R.string.auth_error_signup_rejected
            else -> fallback
        }
    }

    fun googleSignIn(activityContext: Context) {
        if (_state.value.submitting) return
        _state.update { it.copy(submitting = true, error = null, sessionExpired = false) }
        viewModelScope.launch {
            // Re-fetch on tap if a prior config fetch failed — never dead-end on a stale blank.
            if (googleClientId.isBlank()) {
                val id = repo.googleClientId()
                if (id.isNotBlank()) {
                    googleClientId = id
                    persistGoogleClientId(id)
                    _state.update { it.copy(googleEnabled = true) }
                }
            }
            if (googleClientId.isBlank()) {
                _state.update {
                    it.copy(submitting = false, error = R.string.auth_error_google_unavailable)
                }
                return@launch
            }
            try {
                when (val result = signInWithGoogle(activityContext, googleClientId)) {
                    is GoogleResult.Success -> {
                        val user = repo.google(result.idToken)
                        _state.update {
                            it.copy(
                                phase = AuthPhase.Authed,
                                user = user,
                                submitting = false,
                                error = null,
                                sessionEpoch = it.sessionEpoch + 1,
                            )
                        }
                    }
                    GoogleResult.Cancelled -> {
                        _state.update { it.copy(submitting = false) } // user dismissed — stay silent
                    }
                    GoogleResult.NoAccount -> {
                        _state.update {
                            it.copy(submitting = false, error = R.string.auth_error_google_no_account)
                        }
                    }
                    is GoogleResult.Error -> {
                        // result.message is Credential Manager's own English exception text.
                        // It named an SDK class more often than it named anything the user
                        // could act on, so it is logged nowhere and shown never.
                        _state.update { it.copy(submitting = false, error = R.string.auth_error_google_failed) }
                    }
                }
            } catch (e: Exception) {
                // The token exchange with our own backend, so a transport failure here is
                // worth telling apart from Google refusing.
                val res = NetworkStatus.reasonFor(getApplication(), e) ?: R.string.auth_error_google_failed
                _state.update { it.copy(submitting = false, error = res) }
            }
        }
    }

    /**
     * Forced sign-out triggered by a 401 elsewhere (session expired).
     *
     * [AuthState.sessionExpired] is what separates this from a sign-out the user asked for.
     * Without it the app simply swapped the chat screen for an empty sign-in form and said
     * nothing — from the user's side, an app that logged them out for no reason.
     */
    fun forceSignOut() {
        api.cookieJar.clear()
        _state.update { signedOut(it).copy(sessionExpired = true) }
    }

    fun logout() {
        viewModelScope.launch {
            repo.logout()
            // No notice: the user tapped Log out and the screen changed in front of them.
            _state.update { signedOut(it) }
        }
    }

    /**
     * The signed-out state. Built from the previous state rather than a bare `AuthState()`:
     *  - `googleEnabled` is CONFIG, not session state. Defaulting it back to false hid
     *    "Continue with Google" after every sign-out until a fetch happened to land.
     *  - `sessionEpoch` is bumped, never reset, so the account-scoped ViewModel store is torn
     *    down at sign-out and the next account can never be handed a reused epoch.
     */
    private fun signedOut(prev: AuthState) = AuthState(
        phase = AuthPhase.NeedsAuth,
        googleEnabled = prev.googleEnabled,
        sessionEpoch = prev.sessionEpoch + 1,
    )

    private companion object {
        const val GOOGLE_PREFS = "pervagans_auth"
        const val KEY_GOOGLE_CLIENT_ID = "google_client_id"
    }
}
