package com.pervagans.app.ui.components

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.outlined.Flag
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import com.pervagans.app.R
import com.pervagans.app.ui.theme.PervagansTheme
import com.pervagans.app.ui.theme.arabicContentFamily

/**
 * In-app reporting for AI-generated output. Play's generative-AI policy requires a
 * reporting affordance on the generated result itself, so this lives on the image
 * result and in the deck viewer rather than buried in Settings.
 *
 * There is NO backend abuse endpoint (the Go API exposes none, and the Next.js proxy
 * only forwards the `/api/backend` prefix), so a report is delivered as a prefilled message to
 * the published support address — the same channel the live legal pages name. The
 * user still presses Send in their mail app, which is deliberate: it gives them a
 * copy and a reply-to. When a real endpoint lands, only [sendReport] changes.
 */
private const val REPORT_ADDRESS = "support@pervagans.com"

/** What kind of generated output is being reported — picks the noun in the subject line. */
enum class ReportKind(@StringRes internal val label: Int) {
    IMAGE(R.string.report_kind_image),
    PRESENTATION(R.string.report_kind_presentation),
}

/**
 * Everything the safety team needs to find one generated result again. [contentId] is
 * the server-side id when we have it; [reference] is the image URL or deck id, which is
 * what actually makes the item retrievable if the id is missing.
 */
data class ReportedContent(
    val kind: ReportKind,
    val contentId: String = "",
    val model: String = "",
    val prompt: String = "",
    val reference: String = "",
)

/** Policy categories, in the order Play's own reporting flows use. */
private enum class ReportReason(@StringRes val label: Int) {
    SEXUAL(R.string.report_reason_sexual),
    VIOLENT(R.string.report_reason_violent),
    HATE(R.string.report_reason_hate),
    CHILD_SAFETY(R.string.report_reason_child_safety),
    DECEPTIVE(R.string.report_reason_deceptive),
    ILLEGAL(R.string.report_reason_illegal),
    OTHER(R.string.report_reason_other),
}

/**
 * Report entry point for a media overlay — same 34dp translucent disc as the
 * Save/Share buttons it sits beside, so the row stays even.
 */
@Composable
fun ReportContentOverlayButton(content: ReportedContent, modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    Box(
        modifier
            .size(34.dp)
            .clip(CircleShape)
            .background(Color.Black.copy(alpha = 0.5f))
            .clickable { open = true },
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            Icons.Outlined.Flag,
            stringResource(R.string.report_action),
            tint = Color.White,
            modifier = Modifier.size(18.dp),
        )
    }
    if (open) ReportContentDialog(content) { open = false }
}

/** Report entry point for a text row — used in the history preview's action row. */
@Composable
fun ReportContentTextButton(content: ReportedContent, modifier: Modifier = Modifier) {
    val extra = PervagansTheme.extra
    var open by remember { mutableStateOf(false) }
    Text(
        stringResource(R.string.report_action),
        style = MaterialTheme.typography.labelLarge,
        color = extra.muted,
        modifier = modifier
            .clip(RoundedCornerShape(999.dp))
            .clickable { open = true }
            .padding(horizontal = 14.dp, vertical = 8.dp),
    )
    if (open) ReportContentDialog(content) { open = false }
}

/** Report entry point for a top bar — plain tinted icon, no disc. */
@Composable
fun ReportContentBarButton(content: ReportedContent, modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    Box(
        modifier
            .size(44.dp)
            .clip(CircleShape)
            .clickable { open = true },
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            Icons.Outlined.Flag,
            stringResource(R.string.report_action),
            tint = MaterialTheme.colorScheme.onBackground,
            modifier = Modifier.size(22.dp),
        )
    }
    if (open) ReportContentDialog(content) { open = false }
}

/** Reason picker + optional free-text note. Send stays inert until a reason is chosen. */
@Composable
private fun ReportContentDialog(content: ReportedContent, onDismiss: () -> Unit) {
    val extra = PervagansTheme.extra
    val context = LocalContext.current
    var reason by remember { mutableStateOf<ReportReason?>(null) }
    var details by remember { mutableStateOf("") }
    val noMailApp = stringResource(R.string.report_no_mail_app)

    Dialog(onDismissRequest = onDismiss) {
        Column(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(20.dp))
                .background(extra.panelSolid)
                .border(1.dp, extra.borderStrong, RoundedCornerShape(20.dp))
                .padding(18.dp),
        ) {
            Text(
                stringResource(R.string.report_title),
                style = MaterialTheme.typography.titleLarge,
                color = MaterialTheme.colorScheme.onSurface,
            )
            Spacer(Modifier.height(6.dp))
            Text(
                stringResource(R.string.report_subtitle),
                style = MaterialTheme.typography.bodySmall,
                color = extra.muted,
            )
            Spacer(Modifier.height(14.dp))

            // The list plus the note can outgrow a short screen in landscape, so the
            // body scrolls and the actions below stay reachable.
            Column(
                Modifier
                    .heightIn(max = 320.dp)
                    .verticalScroll(rememberScrollState()),
            ) {
                ReportReason.entries.forEach { r ->
                    val selected = reason == r
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(if (selected) extra.primary.copy(alpha = 0.16f) else Color.Transparent)
                            .clickable { reason = r }
                            .padding(horizontal = 12.dp, vertical = 11.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            stringResource(r.label),
                            style = MaterialTheme.typography.bodyMedium,
                            color = if (selected) MaterialTheme.colorScheme.onSurface else extra.ink2,
                            modifier = Modifier.weight(1f),
                        )
                        if (selected) Icon(Icons.Filled.Check, null, tint = extra.primary, modifier = Modifier.size(18.dp))
                    }
                }

                Spacer(Modifier.height(12.dp))
                Box(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(extra.surface2)
                        .border(1.dp, extra.border, RoundedCornerShape(12.dp))
                        .padding(12.dp),
                ) {
                    BasicTextField(
                        value = details,
                        onValueChange = { details = it },
                        modifier = Modifier.fillMaxWidth().height(64.dp),
                        // The note is user content: it may be Arabic while the UI is English,
                        // which the locale-driven type ramp cannot see (see Type.kt).
                        textStyle = LocalTextStyle.current.copy(
                            color = MaterialTheme.colorScheme.onSurface,
                            fontSize = MaterialTheme.typography.bodyMedium.fontSize,
                            fontFamily = arabicContentFamily(details),
                        ),
                        cursorBrush = SolidColor(extra.primary),
                        decorationBox = { inner ->
                            if (details.isEmpty()) {
                                Text(
                                    stringResource(R.string.report_details_hint),
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = extra.muted,
                                )
                            }
                            inner()
                        },
                    )
                }
            }

            Spacer(Modifier.height(16.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
                Text(
                    stringResource(R.string.report_cancel),
                    style = MaterialTheme.typography.labelLarge,
                    color = extra.muted,
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .clickable { onDismiss() }
                        .padding(horizontal = 14.dp, vertical = 8.dp),
                )
                Spacer(Modifier.width(8.dp))
                val active = reason != null
                Text(
                    stringResource(R.string.report_submit),
                    style = MaterialTheme.typography.labelLarge,
                    color = if (active) extra.primary else extra.muted,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .background(if (active) extra.primary.copy(alpha = 0.16f) else extra.surface2)
                        .border(
                            1.dp,
                            if (active) extra.primary.copy(alpha = 0.5f) else extra.border,
                            RoundedCornerShape(999.dp),
                        )
                        .clickable(enabled = active) {
                            val r = reason ?: return@clickable
                            if (!sendReport(context, content, context.getString(r.label), details.trim())) {
                                Toast.makeText(context, noMailApp, Toast.LENGTH_LONG).show()
                            }
                            onDismiss()
                        }
                        .padding(horizontal = 16.dp, vertical = 8.dp),
                )
            }
        }
    }
}

/**
 * Hands the report to the user's mail app, prefilled and addressed. Returns false only
 * when nothing on the device can take it, so the caller can surface the address.
 *
 * ACTION_SENDTO with a mailto: URI is tried first because it reaches mail clients only.
 * Package-visibility filtering on API 30+ makes resolveActivity() lie about mailto:
 * without a <queries> entry, but startActivity() itself is never filtered — hence the
 * try/catch rather than a pre-flight query. ACTION_SEND is the fallback for devices with
 * no mail client but some other way to send text.
 */
private fun sendReport(context: Context, content: ReportedContent, reason: String, details: String): Boolean {
    val kind = context.getString(content.kind.label)
    val subject = context.getString(R.string.report_email_subject, kind)
    val body = context.getString(
        R.string.report_email_body,
        reason,
        details.ifBlank { context.getString(R.string.report_details_none) },
        kind,
        content.contentId.ifBlank { context.getString(R.string.report_value_unknown) },
        content.model.ifBlank { context.getString(R.string.report_value_unknown) },
        content.prompt.ifBlank { context.getString(R.string.report_value_unknown) },
        content.reference.ifBlank { context.getString(R.string.report_value_unknown) },
    )

    val mail = Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:$REPORT_ADDRESS")).apply {
        putExtra(Intent.EXTRA_EMAIL, arrayOf(REPORT_ADDRESS))
        putExtra(Intent.EXTRA_SUBJECT, subject)
        putExtra(Intent.EXTRA_TEXT, body)
    }
    try {
        context.startActivity(mail)
        return true
    } catch (_: ActivityNotFoundException) {
        // fall through
    }

    val share = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_EMAIL, arrayOf(REPORT_ADDRESS))
        putExtra(Intent.EXTRA_SUBJECT, subject)
        putExtra(Intent.EXTRA_TEXT, body)
    }
    return try {
        context.startActivity(Intent.createChooser(share, subject))
        true
    } catch (_: ActivityNotFoundException) {
        false
    }
}
