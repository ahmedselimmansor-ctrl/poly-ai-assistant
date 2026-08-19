package com.pervagans.app.ui.chat

import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.LinkInteractionListener
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.pervagans.app.R
import com.pervagans.app.data.ApiClient
import com.pervagans.app.ui.theme.PervagansTheme
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

/** Rose-ish inline-code ink (web `--code-ink`). Dark keeps the luminous rose; light uses a
 * darker rose so `code` clears AA on the near-white panel. */
private val DarkCodeInk = Color(0xFFE8B7C4)
private val LightCodeInk = Color(0xFFB23A5B)

/** JetBrains Mono for code, with IBM Plex Sans Arabic as a fallback so Arabic in code
 * or comments renders with a proper Arabic face instead of tofu. */
private val CodeFont = FontFamily(
    Font(R.font.jetbrainsmono_variable, FontWeight.Normal),
    Font(R.font.ibmplexsansarabic_regular, FontWeight.Normal),
)

private sealed interface MdBlock {
    data class Para(val text: String) : MdBlock
    data class Heading(val level: Int, val text: String) : MdBlock
    data class Bullet(val text: String) : MdBlock
    data class Numbered(val number: Int, val text: String) : MdBlock
    data class Quote(val text: String) : MdBlock
    data class Code(val code: String, val lang: String) : MdBlock
    data class Table(val header: List<String>, val rows: List<List<String>>) : MdBlock
}

/** Lightweight GFM-subset renderer: fenced code, headings, lists, quotes, and inline
 * bold/italic/code/links. Re-parses on content change so it works during streaming. */
@Composable
fun MarkdownText(
    text: String,
    modifier: Modifier = Modifier,
    color: Color = LocalContentColor.current,
) {
    // Debounced, off-main parse: during streaming the whole answer changes ~20x/sec, and
    // re-parsing all of it on the main thread each flush drops frames. produceState cancels the
    // pending parse on every new token and only settles ~160ms after the stream pauses, while the
    // final text always triggers one last parse. First content parses immediately (no blank flash),
    // and parseBlocks itself runs on Dispatchers.Default.
    val blocks by produceState(initialValue = emptyList<MdBlock>(), text) {
        if (value.isEmpty()) {
            value = withContext(Dispatchers.Default) { parseBlocks(text) }
        } else {
            delay(160)
            value = withContext(Dispatchers.Default) { parseBlocks(text) }
        }
    }
    val linkColor = PervagansTheme.extra.primary
    val ink2 = PervagansTheme.extra.ink2
    val codeInk = if (PervagansTheme.extra.isDark) DarkCodeInk else LightCodeInk
    val link = rememberLinkListener()
    Column(modifier, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        blocks.forEach { block ->
            when (block) {
                // Code stays LTR regardless of surrounding language.
                is MdBlock.Code -> CodeBlock(block.code)
                is MdBlock.Heading -> DirectionalBlock(block.text) {
                    val rendered = remember(block.text, color, linkColor, codeInk, link) { inline(block.text, color, linkColor, codeInk, link) }
                    Text(
                        text = rendered,
                        style = when (block.level) {
                            1 -> MaterialTheme.typography.headlineSmall
                            2 -> MaterialTheme.typography.titleLarge
                            else -> MaterialTheme.typography.titleMedium
                        },
                        color = color,
                    )
                }
                is MdBlock.Bullet -> DirectionalBlock(block.text) {
                    val rendered = remember(block.text, color, linkColor, codeInk, link) { inline(block.text, color, linkColor, codeInk, link) }
                    ListRow(marker = "•  ", content = rendered, color = color)
                }
                is MdBlock.Numbered -> DirectionalBlock(block.text) {
                    val rendered = remember(block.text, color, linkColor, codeInk, link) { inline(block.text, color, linkColor, codeInk, link) }
                    ListRow(marker = "${block.number}.  ", content = rendered, color = color)
                }
                is MdBlock.Quote -> DirectionalBlock(block.text) {
                    val rendered = remember(block.text, ink2, linkColor, codeInk, link) { inline(block.text, ink2, linkColor, codeInk, link) }
                    QuoteBlock(rendered)
                }
                is MdBlock.Table -> DirectionalBlock(tableText(block)) {
                    TableBlock(block, color, linkColor, codeInk, link)
                }
                is MdBlock.Para -> DirectionalBlock(block.text) {
                    val rendered = remember(block.text, color, linkColor, codeInk, link) { inline(block.text, color, linkColor, codeInk, link) }
                    Text(rendered, color = color, style = MaterialTheme.typography.bodyLarge)
                }
            }
        }
    }
}

// ---- links ----

/** Schemes we are willing to hand to the system. A link target is model output, i.e. untrusted
 * text: `javascript:`, `intent:`, `file:`, `content:`, `data:` and app deep links are refused
 * rather than dispatched. mailto/tel are kept — models emit them for contact details and the
 * system handles both — and a device without a mail/dialer app degrades to the toast below. */
private val LinkSchemes = setOf("http", "https", "mailto", "tel")

/**
 * Normalizes a markdown link target to something openable, or null when it must be refused.
 *
 * Models routinely emit in-document anchors ("#overview") and site-relative paths ("/terms").
 * Neither has a scheme, so ACTION_VIEW resolves nothing on EVERY device — and the default link
 * handling (AndroidUriHandler) rethrows that ActivityNotFoundException as IllegalArgumentException,
 * which nothing catches and which kills the process. Relative paths are resolved against the real
 * web origin; an anchor has no counterpart in the app, so it is refused.
 */
private fun resolveLink(raw: String): String? {
    val s = raw.trim()
    if (s.isEmpty() || s.startsWith("#")) return null
    if (s.startsWith("//")) return "https:$s"                  // protocol-relative
    if (s.startsWith("/")) return ApiClient.ORIGIN + s          // site-relative → pervagans.com
    val scheme = runCatching { Uri.parse(s).scheme }.getOrNull()?.lowercase()
    return when {
        scheme == null -> "https://$s"                          // bare host ("pervagans.com/terms")
        scheme in LinkSchemes -> s
        else -> null
    }
}

/**
 * Click handler for assistant links. Replaces Compose's default (which routes to
 * AndroidUriHandler and crashes when nothing can handle the URI): the target is validated first,
 * and the launch itself is wrapped so a missing handler degrades to a toast.
 *
 * There is deliberately no `resolveActivity` pre-check: under targetSdk 30+ package visibility it
 * returns null unless the manifest declares a matching <queries> entry, so it would refuse links
 * that actually open. Catching the launch is what guarantees we never crash.
 */
@Composable
private fun rememberLinkListener(): LinkInteractionListener {
    val context = LocalContext.current
    // Localized inline (AR/EN) like the composer's vision note, so this needs no res change.
    val ar = LocalConfiguration.current.locales[0].language == "ar"
    return remember(context, ar) {
        LinkInteractionListener { annotation ->
            val target = (annotation as? LinkAnnotation.Url)?.url?.let(::resolveLink)
            val opened = target != null && runCatching {
                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(target)))
            }.isSuccess
            if (!opened) {
                val msg = if (ar) "تعذّر فتح هذا الرابط" else "Can't open this link"
                Toast.makeText(context, msg, Toast.LENGTH_SHORT).show()
            }
        }
    }
}

/**
 * Wraps RTL blocks in an RTL layout direction so the quote accent bar, rounded corners, table
 * column order, and every Start/End alignment mirror for Arabic/Hebrew content. Direction is a
 * paragraph-level strong-char majority (see [isRtl]), not first-strong.
 */
@Composable
private fun DirectionalBlock(text: String, content: @Composable () -> Unit) {
    if (isRtl(text)) {
        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl, content = content)
    } else {
        content()
    }
}

/** Flattened cell text of a table, used only for its block-level direction detection. */
private fun tableText(t: MdBlock.Table): String = (t.header + t.rows.flatten()).joinToString(" ")

/** List row: marker then content. Under an RTL layout direction the Row and text alignment
 * mirror automatically, so the marker sits on the right for Arabic/Hebrew. */
@Composable
private fun ListRow(marker: String, content: AnnotatedString, color: Color) {
    Row(Modifier.fillMaxWidth()) {
        Text(marker, color = color, style = MaterialTheme.typography.bodyLarge)
        Text(
            content,
            color = color,
            style = MaterialTheme.typography.bodyLarge,
            modifier = Modifier.weight(1f),
        )
    }
}

@Composable
private fun QuoteBlock(content: AnnotatedString) {
    val extra = PervagansTheme.extra
    Row(
        Modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min)
            .clip(RoundedCornerShape(topEnd = 8.dp, bottomEnd = 8.dp))
            .background(extra.panelSolid),
    ) {
        Box(
            Modifier
                .width(4.dp)
                .fillMaxHeight()
                .background(extra.borderStrong),
        )
        Text(
            content,
            color = extra.ink2,
            style = MaterialTheme.typography.bodyLarge,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
        )
    }
}

@Composable
private fun TableBlock(
    table: MdBlock.Table,
    color: Color,
    linkColor: Color,
    codeInk: Color,
    link: LinkInteractionListener,
) {
    val extra = PervagansTheme.extra
    val cols = table.header.size
    // Auto-size columns: cells share width evenly and wrap. Numeric columns right-align.
    val numericCols = remember(table) { (0 until cols).map { columnIsNumeric(table, it) } }
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .border(1.dp, extra.border, RoundedCornerShape(10.dp)),
    ) {
        // Header
        Row(Modifier.fillMaxWidth().background(extra.surface2)) {
            table.header.forEachIndexed { idx, cell ->
                val rendered = remember(cell, color, linkColor, codeInk, link) { inline(cell, color, linkColor, codeInk, link) }
                Text(
                    rendered,
                    color = color,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.SemiBold,
                    textAlign = if (numericCols.getOrElse(idx) { false }) TextAlign.End else TextAlign.Start,
                    modifier = Modifier.weight(1f).padding(horizontal = 12.dp, vertical = 8.dp),
                )
            }
        }
        table.rows.forEach { row ->
            Box(Modifier.fillMaxWidth().height(1.dp).background(extra.border))
            Row(Modifier.fillMaxWidth()) {
                for (idx in 0 until cols) {
                    val cell = row.getOrNull(idx).orEmpty()
                    val rendered = remember(cell, color, linkColor, codeInk, link) { inline(cell, color, linkColor, codeInk, link) }
                    Text(
                        rendered,
                        color = color,
                        style = MaterialTheme.typography.bodyMedium,
                        textAlign = if (numericCols.getOrElse(idx) { false }) TextAlign.End else TextAlign.Start,
                        modifier = Modifier.weight(1f).padding(horizontal = 12.dp, vertical = 8.dp),
                    )
                }
            }
        }
    }
}

/** A column is numeric when every non-empty body cell parses as a number (allowing %, currency, commas, signs). */
private fun columnIsNumeric(table: MdBlock.Table, idx: Int): Boolean {
    val cells = table.rows.mapNotNull { it.getOrNull(idx)?.trim() }.filter { it.isNotEmpty() }
    return cells.isNotEmpty() && cells.all { isNumericCell(it) }
}

private fun isNumericCell(s: String): Boolean {
    // Normalize Arabic-Indic (٠-٩) and Eastern Arabic-Indic (۰-۹) digits and separators to ASCII
    // first, so Arabic numeric columns are detected and right-aligned like Latin ones.
    val cleaned = normalizeDigits(s)
        .replace('٫', '.')                       // Arabic decimal separator U+066B
        .replace(Regex("[,%$€£¥٬٪\\s]"), "")      // grouping / percent (ASCII + Arabic)
        .removePrefix("+").removePrefix("-")
    return cleaned.isNotEmpty() && cleaned.matches(Regex("^\\d+(\\.\\d+)?$"))
}

/** Maps Arabic-Indic (U+0660..0669) and Eastern Arabic-Indic (U+06F0..06F9) digits to ASCII 0-9. */
private fun normalizeDigits(s: String): String = buildString(s.length) {
    for (ch in s) {
        append(
            when (ch) {
                in '٠'..'٩' -> '0' + (ch - '٠')
                in '۰'..'۹' -> '0' + (ch - '۰')
                else -> ch
            },
        )
    }
}

/** Paragraph-level directionality: true when strong RTL chars (Arabic/Hebrew) outnumber strong
 * LTR chars. A majority count (not first-strong) keeps a mostly-Arabic line RTL even when it opens
 * with a Latin token like a URL or a number. */
private fun isRtl(text: String): Boolean {
    var rtl = 0
    var ltr = 0
    for (ch in text) {
        when (Character.getDirectionality(ch)) {
            Character.DIRECTIONALITY_LEFT_TO_RIGHT -> ltr++
            Character.DIRECTIONALITY_RIGHT_TO_LEFT,
            Character.DIRECTIONALITY_RIGHT_TO_LEFT_ARABIC -> rtl++
            else -> {}
        }
    }
    return rtl > ltr
}

@Composable
private fun CodeBlock(code: String) {
    val extra = PervagansTheme.extra
    val clipboard = LocalClipboardManager.current
    Box(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(extra.panelSolid)
            .border(1.dp, extra.border, RoundedCornerShape(10.dp)),
    ) {
        Text(
            text = code,
            modifier = Modifier
                .horizontalScroll(rememberScrollState())
                .padding(14.dp),
            style = TextStyle(fontFamily = CodeFont, fontSize = 13.sp, lineHeight = 19.sp),
            color = MaterialTheme.colorScheme.onSurface,
        )
        IconButton(
            onClick = { clipboard.setText(AnnotatedString(code)) },
            modifier = Modifier.padding(2.dp).align(androidx.compose.ui.Alignment.TopEnd),
        ) {
            Icon(Icons.Filled.ContentCopy, contentDescription = "Copy", tint = extra.muted, modifier = Modifier.size(16.dp))
        }
    }
}

// ---- parsing ----

private fun parseBlocks(text: String): List<MdBlock> {
    val out = ArrayList<MdBlock>()
    val lines = text.replace("\r\n", "\n").split("\n")
    var i = 0
    val para = StringBuilder()
    val tableSep = Regex("^\\|?\\s*:?-+:?\\s*(\\|\\s*:?-+:?\\s*)+\\|?\$")

    fun flushPara() {
        if (para.isNotBlank()) out.add(MdBlock.Para(para.toString().trim()))
        para.setLength(0)
    }

    fun splitCells(row: String): List<String> {
        var s = row.trim()
        if (s.startsWith("|")) s = s.substring(1)
        if (s.endsWith("|")) s = s.substring(0, s.length - 1)
        return s.split("|").map { it.trim() }
    }

    while (i < lines.size) {
        val line = lines[i]
        val trimmed = line.trimStart()
        when {
            trimmed.contains("|") && i + 1 < lines.size && tableSep.matches(lines[i + 1].trim()) -> {
                flushPara()
                val header = splitCells(trimmed)
                i += 2 // consume header + separator
                val rows = ArrayList<List<String>>()
                while (i < lines.size && lines[i].trim().contains("|") && lines[i].isNotBlank()) {
                    rows.add(splitCells(lines[i].trim()))
                    i++
                }
                out.add(MdBlock.Table(header, rows))
                continue // i already advanced past the table
            }
            trimmed.startsWith("```") -> {
                flushPara()
                val lang = trimmed.removePrefix("```").trim()
                val code = StringBuilder()
                i++
                while (i < lines.size && !lines[i].trimStart().startsWith("```")) {
                    code.append(lines[i]).append("\n")
                    i++
                }
                out.add(MdBlock.Code(code.toString().trimEnd('\n'), lang))
            }
            trimmed.startsWith("### ") -> { flushPara(); out.add(MdBlock.Heading(3, trimmed.removePrefix("### "))) }
            trimmed.startsWith("## ") -> { flushPara(); out.add(MdBlock.Heading(2, trimmed.removePrefix("## "))) }
            trimmed.startsWith("# ") -> { flushPara(); out.add(MdBlock.Heading(1, trimmed.removePrefix("# "))) }
            trimmed.startsWith("> ") -> { flushPara(); out.add(MdBlock.Quote(trimmed.removePrefix("> "))) }
            trimmed.startsWith("- ") || trimmed.startsWith("* ") -> {
                flushPara(); out.add(MdBlock.Bullet(trimmed.substring(2)))
            }
            trimmed.matches(Regex("^[0-9٠-٩۰-۹]+\\.\\s.*")) -> {
                flushPara()
                val dot = trimmed.indexOf('.')
                val num = normalizeDigits(trimmed.substring(0, dot)).toIntOrNull() ?: 1
                out.add(MdBlock.Numbered(num, trimmed.substring(dot + 1).trim()))
            }
            trimmed.isBlank() -> flushPara()
            else -> { if (para.isNotEmpty()) para.append(" "); para.append(trimmed) }
        }
        i++
    }
    flushPara()
    return out
}

/** Inline: **bold**, *italic* / _italic_, `code`, [text](url). */
private fun inline(
    text: String,
    base: Color,
    linkColor: Color,
    codeInk: Color,
    link: LinkInteractionListener,
): AnnotatedString = buildAnnotatedString {
    var i = 0
    fun emitCode(s: String) {
        // Tinted chip: ink @8% fill + theme-aware rose code ink. (Per-span borders aren't
        // expressible in AnnotatedString, so the background tint stands in for the web border.)
        withStyle(
            SpanStyle(
                fontFamily = CodeFont,
                fontSize = 13.5.sp,
                color = codeInk,
                background = base.copy(alpha = 0.08f),
            ),
        ) { append(s) }
    }
    while (i < text.length) {
        val c = text[i]
        when {
            c == '`' -> {
                val end = text.indexOf('`', i + 1)
                if (end > i) { emitCode(text.substring(i + 1, end)); i = end + 1 } else { append(c); i++ }
            }
            c == '*' && i + 1 < text.length && text[i + 1] == '*' -> {
                val end = text.indexOf("**", i + 2)
                if (end > i) {
                    withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append(text.substring(i + 2, end)) }
                    i = end + 2
                } else { append(c); i++ }
            }
            (c == '*' || c == '_') -> {
                // GFM flanking: an opener may not be intraword (preceding char alphanumeric) or
                // followed by whitespace; a closer may not be preceded by whitespace or followed by
                // an alphanumeric. This keeps `some_variable` and `a*b` literal instead of italic.
                val leftAlnum = i > 0 && text[i - 1].isLetterOrDigit()
                val nextCh = if (i + 1 < text.length) text[i + 1] else ' '
                if (leftAlnum || nextCh.isWhitespace()) {
                    append(c); i++
                } else {
                    var end = text.indexOf(c, i + 1)
                    while (end > i) {
                        val prevWs = text[end - 1].isWhitespace()
                        val afterAlnum = end + 1 < text.length && text[end + 1].isLetterOrDigit()
                        if (end != i + 1 && !prevWs && !afterAlnum) break
                        end = text.indexOf(c, end + 1)
                    }
                    if (end > i) {
                        withStyle(SpanStyle(fontStyle = FontStyle.Italic)) { append(text.substring(i + 1, end)) }
                        i = end + 1
                    } else { append(c); i++ }
                }
            }
            c == '[' -> {
                val close = text.indexOf(']', i)
                val open = if (close > 0) text.indexOf('(', close) else -1
                val end = if (open > 0) text.indexOf(')', open) else -1
                if (close > i && open == close + 1 && end > open) {
                    val label = text.substring(i + 1, close)
                    val url = text.substring(open + 1, end)
                    // Explicit listener — the default routes to AndroidUriHandler, which turns an
                    // unresolvable URI into an uncaught IllegalArgumentException (see resolveLink).
                    withLink(LinkAnnotation.Url(url, linkInteractionListener = link)) {
                        withStyle(
                            SpanStyle(
                                color = linkColor,
                                textDecoration = TextDecoration.Underline,
                                fontWeight = FontWeight.Medium,
                            ),
                        ) { append(label) }
                    }
                    i = end + 1
                } else { append(c); i++ }
            }
            else -> { append(c); i++ }
        }
    }
}
