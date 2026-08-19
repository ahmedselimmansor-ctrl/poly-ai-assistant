package com.pervagans.app

import android.content.Context
import android.content.res.Configuration
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.WindowCompat
import androidx.lifecycle.HasDefaultViewModelProviderFactory
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.viewmodel.CreationExtras
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import androidx.lifecycle.viewmodel.compose.viewModel
import com.pervagans.app.data.SettingsStore
import com.pervagans.app.data.ThemeMode
import com.pervagans.app.ui.auth.AuthPhase
import com.pervagans.app.ui.auth.AuthViewModel
import com.pervagans.app.ui.auth.LoginScreen
import com.pervagans.app.ui.chat.ChatRoute
import com.pervagans.app.ui.theme.PervagansTheme
import java.util.Locale

class MainActivity : ComponentActivity() {
    // Language the Activity was created with; used to detect a change and recreate().
    private var appliedLanguage: String = SettingsStore.LANG_SYSTEM

    override fun attachBaseContext(base: Context) {
        val lang = SettingsStore.readLanguage(base)
        appliedLanguage = lang
        super.attachBaseContext(if (lang == SettingsStore.LANG_SYSTEM) base else base.withLocale(lang))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        setContent {
            val app = application as PervagansApp
            val authVm: AuthViewModel = viewModel()
            val mode by app.settings.themeMode.collectAsStateWithLifecycle()
            val language by app.settings.language.collectAsStateWithLifecycle()
            val dark = when (mode) {
                ThemeMode.SYSTEM -> isSystemInDarkTheme()
                ThemeMode.DARK -> true
                ThemeMode.LIGHT -> false
            }
            // Light theme needs dark status/nav-bar icons and vice versa; keyed on `dark`.
            SideEffect {
                WindowCompat.getInsetsController(window, window.decorView).apply {
                    isAppearanceLightStatusBars = !dark
                    isAppearanceLightNavigationBars = !dark
                }
            }
            // Server-signalled session expiry -> force sign-out on the UI.
            LaunchedEffect(Unit) {
                lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
                    app.api.sessionExpired.collect { authVm.forceSignOut() }
                }
            }
            // Re-create the Activity when the app language changes so the new
            // locale is applied through attachBaseContext.
            LaunchedEffect(language) {
                if (language != appliedLanguage) recreate()
            }
            PervagansTheme(darkTheme = dark) {
                PervagansRoot(authVm, activity = this)
            }
        }
    }
}

/** Wrap a context with the given app language (e.g. "en" / "ar"), setting layout direction. */
private fun Context.withLocale(lang: String): Context {
    val locale = Locale(lang)
    Locale.setDefault(locale)
    val config = Configuration(resources.configuration).apply {
        setLocale(locale)
        setLayoutDirection(locale)
    }
    return createConfigurationContext(config)
}

@Composable
private fun PervagansRoot(authVm: AuthViewModel, activity: ComponentActivity) {
    val auth by authVm.state.collectAsStateWithLifecycle()
    when (auth.phase) {
        AuthPhase.Checking -> LoadingScreen()
        AuthPhase.NeedsAuth -> LoginScreen(authVm)
        // Everything behind the sign-in wall runs inside a session-scoped ViewModel store.
        AuthPhase.Authed -> SessionScope(auth.sessionEpoch, activity) {
            ChatRoute(onLogout = { authVm.logout() })
        }
    }
}

/**
 * Scopes every ViewModel created by [content] to the CURRENT session instead of to the Activity.
 *
 * There is no NavHost here, so a bare `viewModel()` resolves against the single Activity
 * ViewModelStore — and logout does not recreate the Activity (it only flips AuthPhase), so that
 * store, and everything account-scoped in it (settings profile, image-studio thumbnails and their
 * prompts, decks, chat), would otherwise survive into the next account that signs in on the device.
 *
 * Providing our own [LocalViewModelStoreOwner] fixes that at the root: [sessionEpoch] strictly
 * increases on every sign-in AND sign-out (see AuthViewModel), so a session change swaps in a fresh,
 * empty store and clears the previous one. No screen has to remember to reset itself. The `key`
 * additionally disposes the subtree so per-screen `remember`ed UI state (open sub-screen, drawer,
 * sheets) doesn't straddle the boundary either.
 */
@Composable
private fun SessionScope(sessionEpoch: Int, activity: ComponentActivity, content: @Composable () -> Unit) {
    // Lives in the ACTIVITY store, so the session store survives configuration changes
    // (a rotation must not throw away the open chat) while still dying on a session change.
    val stores: SessionViewModelStores = viewModel()
    val owner = remember(sessionEpoch) { SessionViewModelStoreOwner(activity, stores.storeFor(sessionEpoch)) }
    key(sessionEpoch) {
        CompositionLocalProvider(LocalViewModelStoreOwner provides owner, content = content)
    }
}

/** Retains one session-scoped [ViewModelStore] across configuration changes; see [SessionScope]. */
class SessionViewModelStores : ViewModel() {
    private var epoch: Int? = null
    private var store = ViewModelStore()

    fun storeFor(sessionEpoch: Int): ViewModelStore {
        if (epoch != sessionEpoch) {
            store.clear() // tears down the previous account's ViewModels (onCleared → cancel + wipe)
            store = ViewModelStore()
            epoch = sessionEpoch
        }
        return store
    }

    override fun onCleared() {
        store.clear()
    }
}

/**
 * A [ViewModelStoreOwner] backed by [store] that constructs ViewModels exactly as the Activity
 * would: the delegated factory keeps AndroidViewModel's Application injection working, and the
 * delegated creation extras keep ChatViewModel's SavedStateHandle wired to the Activity's saved
 * state so the composer draft still survives process death.
 */
private class SessionViewModelStoreOwner(
    private val activity: ComponentActivity,
    override val viewModelStore: ViewModelStore,
) : ViewModelStoreOwner, HasDefaultViewModelProviderFactory {
    override val defaultViewModelProviderFactory: ViewModelProvider.Factory
        get() = activity.defaultViewModelProviderFactory
    override val defaultViewModelCreationExtras: CreationExtras
        get() = activity.defaultViewModelCreationExtras
}

@Composable
private fun LoadingScreen() {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        CircularProgressIndicator(color = MaterialTheme.colorScheme.primary)
    }
}
