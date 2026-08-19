package com.pervagans.app.data

import com.pervagans.app.data.model.GoogleRequest
import com.pervagans.app.data.model.LoginRequest
import com.pervagans.app.data.model.SignupRequest
import com.pervagans.app.data.model.UsageSummary
import com.pervagans.app.data.model.User
import com.pervagans.app.data.model.UserEnvelope
import kotlinx.serialization.Serializable

@Serializable
private data class GoogleConfig(val clientId: String = "")

class AuthRepository(private val api: ApiClient) {

    fun hasSession(): Boolean = api.cookieJar.hasSession()

    suspend fun me(): User = api.getJson<UserEnvelope>("/api/auth/me").user

    suspend fun login(email: String, password: String, mfaCode: String? = null): User =
        api.postJson<LoginRequest, UserEnvelope>(
            "/api/auth/login",
            LoginRequest(email.trim(), password, mfaCode?.trim()?.ifBlank { null }),
        ).user

    suspend fun signup(email: String, password: String, displayName: String?): User =
        api.postJson<SignupRequest, UserEnvelope>(
            "/api/auth/signup",
            SignupRequest(email.trim(), password, displayName?.trim()?.ifBlank { null }),
        ).user

    suspend fun google(idToken: String): User =
        api.postJson<GoogleRequest, UserEnvelope>("/api/auth/google", GoogleRequest(idToken)).user

    suspend fun googleClientId(): String =
        try {
            api.getJson<GoogleConfig>("/api/auth/google/config").clientId
        } catch (_: Exception) {
            ""
        }

    suspend fun usage(): UsageSummary =
        try {
            api.getJson<UsageSummary>("/api/usage")
        } catch (_: Exception) {
            UsageSummary()
        }

    suspend fun logout() {
        try {
            api.postNoParse("/api/auth/logout")
        } catch (_: Exception) {
            // ignore — clear locally regardless
        } finally {
            api.cookieJar.clear()
        }
    }

    /**
     * Permanently deletes the caller's own account. Play's User Data policy requires
     * this to be reachable in-app because the app can create accounts ([signup]).
     *
     * Unlike [logout] this deliberately does NOT swallow failures: if the server did
     * not delete the account the user must be told, not quietly signed out into
     * thinking it is gone. The local session is cleared only after the server has
     * confirmed, so a failed attempt leaves the user signed in and able to retry.
     */
    suspend fun deleteAccount() {
        api.deleteNoParse("/api/auth/account")
        api.cookieJar.clear()
    }
}
