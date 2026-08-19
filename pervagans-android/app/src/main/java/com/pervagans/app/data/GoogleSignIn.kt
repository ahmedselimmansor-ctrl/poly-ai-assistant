package com.pervagans.app.data

import android.content.Context
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException

/** Outcome of a "Sign in with Google" attempt via Credential Manager. */
sealed class GoogleResult {
    data class Success(val idToken: String) : GoogleResult()
    object Cancelled : GoogleResult()
    object NoAccount : GoogleResult()
    data class Error(val message: String) : GoogleResult()
}

/**
 * Modern "Sign in with Google" via Credential Manager. Returns the Google ID token
 * (JWT) to POST to our backend `/api/auth/google` (which verifies aud == the web
 * client ID), wrapped in a [GoogleResult]. No SHA-1 / Android OAuth client needed —
 * [serverClientId] is our backend's WEB client ID (from GET /api/auth/google/config).
 * [activityContext] MUST be an Activity so Credential Manager can draw its UI.
 */
suspend fun signInWithGoogle(activityContext: Context, serverClientId: String): GoogleResult {
    val credentialManager = CredentialManager.create(activityContext)

    fun optionFor(filterAuthorized: Boolean) = GetGoogleIdOption.Builder()
        .setServerClientId(serverClientId)
        .setFilterByAuthorizedAccounts(filterAuthorized)
        .setAutoSelectEnabled(false)
        .build()

    suspend fun request(filterAuthorized: Boolean): GetCredentialResponse =
        credentialManager.getCredential(
            context = activityContext,
            request = GetCredentialRequest.Builder()
                .addCredentialOption(optionFor(filterAuthorized))
                .build(),
        )

    return try {
        val response = try {
            request(filterAuthorized = true)
        } catch (_: NoCredentialException) {
            // Fall back to showing all accounts; if there are none, surface NoAccount.
            try {
                request(filterAuthorized = false)
            } catch (_: NoCredentialException) {
                return GoogleResult.NoAccount
            }
        }
        val cred = response.credential
        if (cred is CustomCredential && cred.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
            GoogleResult.Success(GoogleIdTokenCredential.createFrom(cred.data).idToken)
        } else {
            GoogleResult.Error("Google sign-in failed")
        }
    } catch (_: GetCredentialCancellationException) {
        GoogleResult.Cancelled
    } catch (_: GetCredentialException) {
        GoogleResult.Error("Google sign-in failed")
    } catch (_: GoogleIdTokenParsingException) {
        GoogleResult.Error("Google sign-in failed")
    }
}
