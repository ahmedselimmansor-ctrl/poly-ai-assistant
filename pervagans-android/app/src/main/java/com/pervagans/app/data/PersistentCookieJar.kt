package com.pervagans.app.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Disk-backed cookie jar. The `pervagans_session` cookie (HttpOnly, 30-day) is the
 * entire auth story — Bearer tokens don't survive the proxy — so it must persist
 * across process death. Cookies are stored/reloaded via OkHttp's Set-Cookie round-trip.
 *
 * At rest the serialized cookie set is encrypted with an AES-256-GCM key held in the
 * Android Keystore (never leaves secure hardware where available). A decrypt failure —
 * or a key invalidated by biometric/lock-screen changes — is treated as "no stored
 * session": the cache stays empty and the (unreadable) pref is cleared.
 */
class PersistentCookieJar(context: Context) : CookieJar {

    private val prefs = context.applicationContext
        .getSharedPreferences("pervagans_session", Context.MODE_PRIVATE)
    private val baseUrl: HttpUrl = "https://pervagans.com".toHttpUrl()
    private val cache = HashMap<String, Cookie>()

    init {
        load()
    }

    private fun load() {
        val serialized = decrypt(prefs.getString(KEY, null))
        if (serialized == null) {
            // Nothing stored, or unreadable/invalidated ciphertext — start fresh.
            if (prefs.contains(KEY)) prefs.edit().remove(KEY).apply()
            return
        }
        serialized.split("\n").forEach { s ->
            if (s.isNotEmpty()) {
                Cookie.parse(baseUrl, s)?.let { c ->
                    if (c.expiresAt > System.currentTimeMillis()) cache[c.name] = c
                }
            }
        }
    }

    @Synchronized
    override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        var changed = false
        for (c in cookies) {
            if (c.expiresAt <= System.currentTimeMillis()) {
                if (cache.remove(c.name) != null) changed = true
            } else {
                cache[c.name] = c
                changed = true
            }
        }
        if (changed) persist()
    }

    @Synchronized
    override fun loadForRequest(url: HttpUrl): List<Cookie> {
        val now = System.currentTimeMillis()
        return cache.values.filter { it.expiresAt > now && it.matches(url) }
    }

    @Synchronized
    fun hasSession(): Boolean {
        val now = System.currentTimeMillis()
        return cache.values.any { it.name == "pervagans_session" && it.expiresAt > now }
    }

    @Synchronized
    fun clear() {
        cache.clear()
        prefs.edit().remove(KEY).apply()
    }

    private fun persist() {
        val serialized = cache.values.joinToString("\n") { it.toString() }
        val encrypted = encrypt(serialized)
        if (encrypted == null) {
            // Can't encrypt (keystore unavailable) — never write plaintext; drop the pref.
            prefs.edit().remove(KEY).apply()
        } else {
            prefs.edit().putString(KEY, encrypted).apply()
        }
    }

    // --- Encryption (Android Keystore, AES-256-GCM, no external deps) ---

    /** Returns Base64(iv + ciphertext), or null if encryption is unavailable. */
    private fun encrypt(plain: String): String? {
        return try {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
            val iv = cipher.iv
            val ciphertext = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
            val combined = ByteArray(iv.size + ciphertext.size)
            System.arraycopy(iv, 0, combined, 0, iv.size)
            System.arraycopy(ciphertext, 0, combined, iv.size, ciphertext.size)
            Base64.encodeToString(combined, Base64.NO_WRAP)
        } catch (e: Exception) {
            null
        }
    }

    /** Decrypts Base64(iv + ciphertext); null on any failure (missing/corrupt/invalidated key). */
    private fun decrypt(stored: String?): String? {
        if (stored.isNullOrEmpty()) return null
        return try {
            val combined = Base64.decode(stored, Base64.NO_WRAP)
            if (combined.size <= IV_LENGTH) return null
            val iv = combined.copyOfRange(0, IV_LENGTH)
            val ciphertext = combined.copyOfRange(IV_LENGTH, combined.size)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(GCM_TAG_BITS, iv))
            String(cipher.doFinal(ciphertext), Charsets.UTF_8)
        } catch (e: KeyPermanentlyInvalidatedException) {
            null
        } catch (e: Exception) {
            null
        }
    }

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        (keyStore.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }

        val keyGenerator = KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE
        )
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        keyGenerator.init(spec)
        return keyGenerator.generateKey()
    }

    private companion object {
        const val KEY = "cookies"
        const val ANDROID_KEYSTORE = "AndroidKeyStore"
        const val KEY_ALIAS = "pervagans_cookie_key"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val IV_LENGTH = 12
        const val GCM_TAG_BITS = 128
    }
}
