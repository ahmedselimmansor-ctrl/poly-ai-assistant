package com.pervagans.app.data

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

enum class ThemeMode { SYSTEM, LIGHT, DARK }

/** Small persisted app-preferences (theme mode + app language). */
class SettingsStore(context: Context) {
    private val prefs = context.applicationContext
        .getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private val _themeMode = MutableStateFlow(load())
    val themeMode: StateFlow<ThemeMode> = _themeMode.asStateFlow()

    /** "system" | "en" | "ar" */
    private val _language = MutableStateFlow(readLanguage(context))
    val language: StateFlow<String> = _language.asStateFlow()

    fun setThemeMode(mode: ThemeMode) {
        _themeMode.value = mode
        prefs.edit().putString(KEY, mode.name).apply()
    }

    fun setLanguage(lang: String) {
        val v = if (lang == "en" || lang == "ar") lang else LANG_SYSTEM
        _language.value = v
        prefs.edit().putString(KEY_LANG, v).apply()
    }

    private fun load(): ThemeMode = runCatching {
        ThemeMode.valueOf(prefs.getString(KEY, ThemeMode.SYSTEM.name) ?: ThemeMode.SYSTEM.name)
    }.getOrDefault(ThemeMode.SYSTEM)

    companion object {
        const val LANG_SYSTEM = "system"
        private const val PREFS = "pervagans_settings"
        private const val KEY = "theme_mode"
        private const val KEY_LANG = "app_language"

        /** Synchronous read of the saved language — safe to call from attachBaseContext. */
        fun readLanguage(context: Context): String {
            val prefs = context.applicationContext
                .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            return prefs.getString(KEY_LANG, LANG_SYSTEM) ?: LANG_SYSTEM
        }
    }
}
