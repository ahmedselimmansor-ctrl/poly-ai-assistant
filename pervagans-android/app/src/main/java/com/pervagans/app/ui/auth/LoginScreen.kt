package com.pervagans.app.ui.auth

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.pervagans.app.ui.components.AuroraBackdrop
import com.pervagans.app.ui.components.GlowingBrandMark
import com.pervagans.app.ui.components.GradientButton
import com.pervagans.app.R
import com.pervagans.app.ui.theme.PervagansTheme

@Composable
fun LoginScreen(vm: AuthViewModel) {
    val state by vm.state.collectAsStateWithLifecycle()
    val extra = PervagansTheme.extra
    val isLogin = state.mode == AuthMode.Login
    val context = LocalContext.current

    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var name by rememberSaveable { mutableStateOf("") }
    var mfa by rememberSaveable { mutableStateOf("") }
    var showPw by rememberSaveable { mutableStateOf(false) }

    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        AuroraBackdrop()
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .systemBarsPadding()
                .imePadding()
                .padding(horizontal = 28.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
        Spacer(Modifier.height(40.dp))
        GlowingBrandMark(size = 60.dp)
        Spacer(Modifier.height(20.dp))
        Text(
            text = stringResource(if (isLogin) R.string.auth_welcome_back else R.string.auth_create_account_title),
            style = MaterialTheme.typography.displaySmall,
            color = MaterialTheme.colorScheme.onBackground,
        )
        Spacer(Modifier.height(6.dp))
        Text(
            text = stringResource(if (isLogin) R.string.auth_subtitle_login else R.string.auth_subtitle_signup),
            style = MaterialTheme.typography.bodyMedium,
            color = extra.muted,
        )
        Spacer(Modifier.height(28.dp))

        Column(Modifier.widthIn(max = 440.dp).fillMaxWidth()) {
            if (!isLogin) {
                AuthField(name, { name = it }, stringResource(R.string.auth_field_name))
                Spacer(Modifier.height(12.dp))
            }
            AuthField(email, { email = it }, stringResource(R.string.auth_field_email), KeyboardType.Email)
            Spacer(Modifier.height(12.dp))
            AuthField(
                value = password,
                onChange = { password = it },
                label = stringResource(R.string.auth_field_password),
                keyboard = KeyboardType.Password,
                visual = if (showPw) VisualTransformation.None else PasswordVisualTransformation(),
                trailing = {
                    IconButton(onClick = { showPw = !showPw }) {
                        Icon(
                            imageVector = if (showPw) Icons.Filled.VisibilityOff else Icons.Filled.Visibility,
                            contentDescription = stringResource(
                                if (showPw) R.string.auth_hide_password else R.string.auth_show_password
                            ),
                            tint = extra.muted,
                        )
                    }
                },
            )
            if (state.mfaRequired) {
                Spacer(Modifier.height(12.dp))
                AuthField(mfa, { mfa = it }, stringResource(R.string.auth_field_mfa), KeyboardType.NumberPassword)
            }

            // Why the user is on this screen at all, when they did not ask to be. Neutral
            // styling, not error red — nothing they did failed, their session simply ran out.
            // Suppressed once there is a real error so one submit never reports twice.
            if (state.sessionExpired && state.error == null) {
                Spacer(Modifier.height(12.dp))
                Text(
                    stringResource(R.string.auth_session_expired_notice),
                    color = extra.muted,
                    style = MaterialTheme.typography.bodySmall,
                )
            }

            // A resource id, resolved here rather than in the ViewModel so it picks up the
            // in-app language (MainActivity wraps the Activity context, not the Application).
            state.error?.let { errorRes ->
                Spacer(Modifier.height(12.dp))
                Text(
                    stringResource(errorRes),
                    color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.bodySmall,
                )
            }

            Spacer(Modifier.height(22.dp))
            GradientButton(
                text = stringResource(if (isLogin) R.string.auth_button_login else R.string.auth_button_signup),
                onClick = { vm.submit(email, password, name, mfa) },
                enabled = email.isNotBlank() && password.isNotBlank(),
                loading = state.submitting,
            )

            if (state.googleEnabled) {
                Spacer(Modifier.height(16.dp))
                OrDivider()
                Spacer(Modifier.height(16.dp))
                GoogleButton(enabled = !state.submitting, onClick = { vm.googleSignIn(context) })
            }

            Spacer(Modifier.height(14.dp))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center, modifier = Modifier.fillMaxWidth()) {
                Text(
                    text = stringResource(if (isLogin) R.string.auth_no_account else R.string.auth_have_account),
                    style = MaterialTheme.typography.bodyMedium,
                    color = extra.muted,
                )
                TextButton(onClick = { vm.setMode(if (isLogin) AuthMode.Signup else AuthMode.Login) }) {
                    Text(
                        text = stringResource(if (isLogin) R.string.auth_create_one else R.string.auth_switch_login),
                        color = extra.primary,
                        style = MaterialTheme.typography.titleSmall,
                    )
                }
            }
        }
        Spacer(Modifier.height(40.dp))
        }
    }
}

@Composable
private fun AuthField(
    value: String,
    onChange: (String) -> Unit,
    label: String,
    keyboard: KeyboardType = KeyboardType.Text,
    visual: VisualTransformation = VisualTransformation.None,
    trailing: @Composable (() -> Unit)? = null,
) {
    val extra = PervagansTheme.extra
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = keyboard),
        visualTransformation = visual,
        trailingIcon = trailing,
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier.fillMaxWidth(),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = extra.primary,
            unfocusedBorderColor = extra.borderStrong,
            focusedContainerColor = extra.panelSolid,
            unfocusedContainerColor = extra.panelSolid,
            focusedLabelColor = extra.primary,
            unfocusedLabelColor = extra.muted,
            cursorColor = extra.primary,
            focusedTextColor = MaterialTheme.colorScheme.onSurface,
            unfocusedTextColor = MaterialTheme.colorScheme.onSurface,
        ),
    )
}

@Composable
private fun OrDivider() {
    val extra = PervagansTheme.extra
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
        Box(Modifier.weight(1f).height(1.dp).background(extra.border))
        Text(stringResource(R.string.auth_or), modifier = Modifier.padding(horizontal = 12.dp), color = extra.muted, style = MaterialTheme.typography.bodySmall)
        Box(Modifier.weight(1f).height(1.dp).background(extra.border))
    }
}

@Composable
private fun GoogleButton(enabled: Boolean, onClick: () -> Unit) {
    val extra = PervagansTheme.extra
    Box(
        Modifier
            .fillMaxWidth()
            .height(52.dp)
            .clip(RoundedCornerShape(14.dp))
            .border(1.dp, extra.borderStrong, RoundedCornerShape(14.dp))
            .clickable(enabled = enabled, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("G", color = extra.primary, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            Spacer(Modifier.width(10.dp))
            Text(stringResource(R.string.auth_continue_google), color = MaterialTheme.colorScheme.onSurface, style = MaterialTheme.typography.titleMedium)
        }
    }
}
