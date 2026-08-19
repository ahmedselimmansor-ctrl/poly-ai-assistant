package com.pervagans.app.util

import android.content.Context
import android.content.res.Configuration
import com.pervagans.app.data.SettingsStore
import java.util.Locale

/**
 * A Context whose resources resolve against the language the user picked INSIDE the app.
 *
 * MainActivity applies the in-app language by wrapping the ACTIVITY's base context
 * (`attachBaseContext`). The Application context is never wrapped, so a ViewModel calling
 * `getApplication<Application>().getString(…)` still resolves against the DEVICE locale:
 * an Arabic user on an English phone was handed English error copy by every studio
 * ViewModel. Anything resolved off the composition (a ViewModel building a message that
 * goes into UI state) has to go through this instead.
 *
 * The language is re-read on every call rather than cached, so switching Settings →
 * Language changes the copy immediately; the Application object is not recreated by the
 * Activity's `recreate()`, so a cached wrapper would stay on the old locale until the
 * process died.
 *
 * Deliberately does NOT call `Locale.setDefault` — that is a process-wide side effect and
 * belongs to MainActivity's one-time activity wrapping, not to a per-message lookup.
 */
fun Context.withAppLocale(): Context {
    val lang = SettingsStore.readLanguage(this)
    if (lang != "en" && lang != "ar") return this // "system" (or anything unknown) → device locale
    val locale = Locale(lang)
    val config = Configuration(resources.configuration).apply {
        setLocale(locale)
        setLayoutDirection(locale)
    }
    return createConfigurationContext(config)
}
