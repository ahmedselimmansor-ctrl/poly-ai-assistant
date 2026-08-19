package com.pervagans.app.ui.settings

import android.app.Application
import android.widget.Toast
import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.LightMode
import androidx.compose.material.icons.filled.SettingsBrightness
import androidx.compose.material.icons.outlined.DeleteForever
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.pervagans.app.PervagansApp
import com.pervagans.app.R
import com.pervagans.app.data.ApiException
import com.pervagans.app.data.SettingsStore
import com.pervagans.app.data.ThemeMode
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import com.pervagans.app.ui.theme.PervagansTheme

data class SettingsUiState(
    val email: String = "",
    val name: String = "",
    val plan: String = "free",
    val credits: Int = 0,
    val creditLimit: Int = 0,
    val loading: Boolean = true,
)

/** Where the account-deletion flow is. [Working] blocks re-entry and dismissal. */
enum class DeleteAccountStage { Idle, Confirming, Working, Done }

data class DeleteAccountUiState(
    val stage: DeleteAccountStage = DeleteAccountStage.Idle,
    /**
     * A resource id rather than a String: this is user-visible copy, and the app
     * ships EN and AR, so the message has to be resolved against the composition's
     * configuration, not baked in the ViewModel.
     */
    @StringRes val error: Int? = null,
)

class SettingsViewModel(app: Application) : AndroidViewModel(app) {
    private val appRef = app as PervagansApp
    private val authRepo = appRef.authRepo
    private val settings = appRef.settings

    val themeMode: StateFlow<ThemeMode> = settings.themeMode
    val language: StateFlow<String> = settings.language

    private val _state = MutableStateFlow(SettingsUiState())
    val state: StateFlow<SettingsUiState> = _state.asStateFlow()

    init {
        viewModelScope.launch {
            val me = runCatching { authRepo.me() }.getOrNull()
            val usage = runCatching { authRepo.usage() }.getOrNull()
            _state.update {
                it.copy(
                    email = me?.email.orEmpty(),
                    name = me?.displayName.orEmpty(),
                    plan = me?.plan ?: "free",
                    credits = usage?.remaining ?: 0,
                    creditLimit = usage?.limit ?: 0,
                    loading = false,
                )
            }
        }
    }

    fun setTheme(mode: ThemeMode) = settings.setThemeMode(mode)
    fun setLanguage(lang: String) = settings.setLanguage(lang)

    private val _deleteAccount = MutableStateFlow(DeleteAccountUiState())
    val deleteAccount: StateFlow<DeleteAccountUiState> = _deleteAccount.asStateFlow()

    fun askDeleteAccount() {
        _deleteAccount.value = DeleteAccountUiState(DeleteAccountStage.Confirming)
    }

    /** No-op while the request is in flight — the account may already be gone. */
    fun dismissDeleteAccount() {
        if (_deleteAccount.value.stage == DeleteAccountStage.Working) return
        _deleteAccount.value = DeleteAccountUiState()
    }

    /**
     * Irreversible. Every failure path returns to [DeleteAccountStage.Confirming] with a
     * message saying the account still exists, so a failed delete is never mistaken for
     * a successful one.
     */
    fun confirmDeleteAccount() {
        if (_deleteAccount.value.stage == DeleteAccountStage.Working) return
        _deleteAccount.value = DeleteAccountUiState(DeleteAccountStage.Working)
        viewModelScope.launch {
            try {
                authRepo.deleteAccount()
                _deleteAccount.value = DeleteAccountUiState(DeleteAccountStage.Done)
            } catch (e: ApiException) {
                // 404 means the row is already gone — a race with a concurrent admin delete
                // (auth.ErrAccountGone). The account the user asked to destroy does not exist,
                // which is the outcome they wanted, so this is Done and not an error. Treating
                // it as a failure left them signed in holding a cookie that resolves to
                // nothing, i.e. a 401 on literally every subsequent request. The sign-out that
                // Done triggers is also what clears the cookie here, since AuthRepository only
                // clears it on a clean return.
                if (e.status == 404) {
                    _deleteAccount.value = DeleteAccountUiState(DeleteAccountStage.Done)
                    return@launch
                }
                _deleteAccount.value = DeleteAccountUiState(
                    stage = DeleteAccountStage.Confirming,
                    error = when {
                        e.status == 401 -> R.string.settings_delete_error_auth
                        // 409 = auth.ErrActiveSubscription. It used to fall through to the
                        // generic "please try again", which is the one instruction guaranteed
                        // not to work: the server refuses identically until the subscription
                        // is cancelled. Naming the blocker is the whole value of this branch.
                        e.status == 409 -> R.string.settings_delete_error_subscription
                        e.status >= 500 -> R.string.settings_delete_error_server
                        else -> R.string.settings_delete_error_generic
                    },
                )
            } catch (_: Exception) {
                // No HTTP response at all — DNS, timeout, offline.
                _deleteAccount.value = DeleteAccountUiState(
                    stage = DeleteAccountStage.Confirming,
                    error = R.string.settings_delete_error_network,
                )
            }
        }
    }
}

@Composable
fun SettingsScreen(onBack: () -> Unit, onLogout: () -> Unit) {
    val vm: SettingsViewModel = viewModel()
    val state by vm.state.collectAsStateWithLifecycle()
    val theme by vm.themeMode.collectAsStateWithLifecycle()
    val language by vm.language.collectAsStateWithLifecycle()
    val deleteState by vm.deleteAccount.collectAsStateWithLifecycle()
    val extra = PervagansTheme.extra

    // The repository already cleared the cookie jar; route through the same callback
    // logout uses so the auth state resets and the user lands on the signed-out
    // screen rather than sitting on Settings with a session that no longer exists.
    //
    // The confirmation is a Toast and not inline copy in the dialog because this screen is
    // torn down in the same breath — anything drawn here dies before it can be read. Without
    // it, the most irreversible action in the app ended in exactly the view that tapping
    // "Log out" ends in, with nothing to tell the two apart. Keyed on `stage`, which only
    // reaches Done once per deletion, so a recomposition cannot repeat it.
    val context = LocalContext.current
    LaunchedEffect(deleteState.stage) {
        if (deleteState.stage == DeleteAccountStage.Done) {
            Toast.makeText(context, context.getString(R.string.settings_delete_done), Toast.LENGTH_LONG).show()
            onLogout()
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .verticalScroll(rememberScrollState()),
    ) {
        Row(
            Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 4.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, stringResource(R.string.settings_back), tint = MaterialTheme.colorScheme.onBackground)
            }
            Text(stringResource(R.string.settings_title), style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onBackground)
        }

        Column(
            Modifier
                // targetSdk 35 forces edge-to-edge, so without this the last control
                // sits under the system navigation bar. Same WindowInsets approach the
                // chat composer uses; applied inside the scroll so the inset becomes
                // trailing space in the content rather than a fixed gutter.
                .windowInsetsPadding(WindowInsets.navigationBars)
                .padding(horizontal = 20.dp),
        ) {
            // Account card
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(extra.surface2)
                    .padding(18.dp),
            ) {
                Text(
                    text = state.name.ifBlank { stringResource(R.string.settings_account_fallback) },
                    style = MaterialTheme.typography.titleLarge,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                if (state.email.isNotBlank()) {
                    Text(state.email, style = MaterialTheme.typography.bodyMedium, color = extra.muted)
                }
                Spacer(Modifier.height(14.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .background(extra.primary.copy(alpha = 0.16f))
                            .border(1.dp, extra.primary.copy(alpha = 0.4f), RoundedCornerShape(999.dp))
                            .padding(horizontal = 12.dp, vertical = 5.dp),
                    ) {
                        Text(
                            stringResource(R.string.settings_plan_badge, state.plan.replaceFirstChar { it.uppercase() }),
                            style = MaterialTheme.typography.labelMedium,
                            color = extra.primary,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                    Spacer(Modifier.width(12.dp))
                    if (state.creditLimit > 0) {
                        Text(
                            stringResource(R.string.settings_credits_left, state.credits, state.creditLimit),
                            style = MaterialTheme.typography.bodySmall,
                            color = extra.muted,
                        )
                    }
                }
            }

            Spacer(Modifier.height(24.dp))
            Text(stringResource(R.string.settings_appearance), style = MaterialTheme.typography.titleSmall, color = extra.muted)
            Spacer(Modifier.height(8.dp))
            ThemeRow(stringResource(R.string.settings_theme_system), Icons.Filled.SettingsBrightness, theme == ThemeMode.SYSTEM) { vm.setTheme(ThemeMode.SYSTEM) }
            ThemeRow(stringResource(R.string.settings_theme_light), Icons.Filled.LightMode, theme == ThemeMode.LIGHT) { vm.setTheme(ThemeMode.LIGHT) }
            ThemeRow(stringResource(R.string.settings_theme_dark), Icons.Filled.DarkMode, theme == ThemeMode.DARK) { vm.setTheme(ThemeMode.DARK) }

            Spacer(Modifier.height(24.dp))
            Text(stringResource(R.string.settings_language), style = MaterialTheme.typography.titleSmall, color = extra.muted)
            Spacer(Modifier.height(8.dp))
            Column(Modifier.selectableGroup()) {
                LanguageRow(stringResource(R.string.settings_language_system), language == SettingsStore.LANG_SYSTEM) { vm.setLanguage(SettingsStore.LANG_SYSTEM) }
                LanguageRow(stringResource(R.string.settings_language_en), language == "en") { vm.setLanguage("en") }
                LanguageRow(stringResource(R.string.settings_language_ar), language == "ar") { vm.setLanguage("ar") }
            }

            Spacer(Modifier.height(28.dp))
            Row(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(MaterialTheme.colorScheme.error.copy(alpha = 0.12f))
                    .clickable { onLogout() }
                    .padding(14.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.AutoMirrored.Filled.Logout, null, tint = MaterialTheme.colorScheme.error, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(10.dp))
                Text(stringResource(R.string.settings_logout), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.titleMedium)
            }

            // Delete account. Play's User Data policy requires an in-app deletion route
            // for any app that can create an account. It is deliberately outlined rather
            // than filled — logout above is the filled row — so the two destructive-looking
            // controls cannot be confused for one another at a glance, and the caption
            // spells out the difference.
            Spacer(Modifier.height(18.dp))
            Row(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .border(1.dp, MaterialTheme.colorScheme.error.copy(alpha = 0.55f), RoundedCornerShape(12.dp))
                    .clickable { vm.askDeleteAccount() }
                    .padding(14.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Outlined.DeleteForever, null, tint = MaterialTheme.colorScheme.error, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(10.dp))
                Text(stringResource(R.string.settings_delete_account), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.titleMedium)
            }
            Spacer(Modifier.height(8.dp))
            Text(
                stringResource(R.string.settings_delete_account_caption),
                style = MaterialTheme.typography.bodySmall,
                color = extra.muted,
            )

            Spacer(Modifier.height(28.dp))
        }
    }

    if (deleteState.stage == DeleteAccountStage.Confirming || deleteState.stage == DeleteAccountStage.Working) {
        val working = deleteState.stage == DeleteAccountStage.Working
        AlertDialog(
            onDismissRequest = { vm.dismissDeleteAccount() },
            title = { Text(stringResource(R.string.settings_delete_confirm_title)) },
            text = {
                Column {
                    // Names what is destroyed. An irreversible action needs an informed
                    // confirmation, not a bare "are you sure?".
                    Text(stringResource(R.string.settings_delete_confirm_body), style = MaterialTheme.typography.bodyMedium)
                    deleteState.error?.let { errorRes ->
                        Spacer(Modifier.height(14.dp))
                        Text(
                            stringResource(errorRes),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.error,
                        )
                    }
                    if (working) {
                        Spacer(Modifier.height(14.dp))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            CircularProgressIndicator(
                                Modifier.size(16.dp),
                                strokeWidth = 2.dp,
                                color = MaterialTheme.colorScheme.error,
                            )
                            Spacer(Modifier.width(10.dp))
                            Text(
                                stringResource(R.string.settings_delete_working),
                                style = MaterialTheme.typography.bodySmall,
                                color = extra.muted,
                            )
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { vm.confirmDeleteAccount() }, enabled = !working) {
                    Text(
                        stringResource(R.string.settings_delete_confirm_cta),
                        color = MaterialTheme.colorScheme.error.copy(alpha = if (working) 0.38f else 1f),
                    )
                }
            },
            dismissButton = {
                TextButton(onClick = { vm.dismissDeleteAccount() }, enabled = !working) {
                    Text(stringResource(R.string.settings_delete_cancel))
                }
            },
        )
    }
}

@Composable
private fun ThemeRow(label: String, icon: ImageVector, selected: Boolean, onClick: () -> Unit) {
    val extra = PervagansTheme.extra
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .clickable { onClick() }
            .padding(horizontal = 4.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, tint = extra.muted, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(14.dp))
        Text(label, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onBackground, modifier = Modifier.weight(1f))
        if (selected) Icon(Icons.Filled.Check, stringResource(R.string.settings_selected), tint = extra.primary, modifier = Modifier.size(20.dp))
    }
}

@Composable
private fun LanguageRow(label: String, selected: Boolean, onClick: () -> Unit) {
    val extra = PervagansTheme.extra
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .selectable(selected = selected, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 4.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onBackground, modifier = Modifier.weight(1f))
        if (selected) Icon(Icons.Filled.Check, stringResource(R.string.settings_selected), tint = extra.primary, modifier = Modifier.size(20.dp))
    }
}
