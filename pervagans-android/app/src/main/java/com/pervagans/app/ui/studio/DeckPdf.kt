package com.pervagans.app.ui.studio

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.text.StaticLayout
import android.text.TextPaint
import android.util.Base64
import androidx.core.content.FileProvider
import com.pervagans.app.PervagansApp
import com.pervagans.app.data.model.Deck
import com.pervagans.app.data.model.Slide
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream

/**
 * Renders a deck to a shareable PDF entirely on-device.
 *
 * Slide images are fetched through the app's cookie-authenticated OkHttp client (media URLs at
 * https://pervagans.com/api/backend/api/media/… require the session cookie) or decoded in-place
 * when they are `data:` URIs, then drawn as a side column that mirrors the on-screen viewer; a
 * placeholder is drawn when a load fails. Text blocks taller than a single page are split
 * line-by-line across continuation pages instead of being clipped. Runs on a background thread
 * (the caller invokes [export] on Dispatchers.IO), so the blocking image fetch is safe here.
 */
object DeckPdf {

    private const val BG = "#0B0A13"
    private const val PANEL = "#16131F"
    private const val MUTED = "#9C95B8"

    fun export(context: Context, deck: Deck): File {
        val doc = PdfDocument()
        val w = 1280
        val h = 720
        val margin = 84f
        val gap = 40f
        val fullContentW = (w - margin * 2).toInt()
        val pageBottom = h - margin
        var pageNum = 0

        deck.slides.forEach { slide ->
            pageNum += 1
            var page = doc.startPage(PdfDocument.PageInfo.Builder(w, h, pageNum).create())
            var canvas = page.canvas
            canvas.drawColor(Color.parseColor(BG))
            var y = margin

            // Column state — a slide image (when present) reserves half the width on the FIRST
            // page only; overflow/continuation pages reset to the full width.
            var colX = margin
            var colW = fullContentW

            fun newPage() {
                doc.finishPage(page)
                pageNum += 1
                page = doc.startPage(PdfDocument.PageInfo.Builder(w, h, pageNum).create())
                canvas = page.canvas
                canvas.drawColor(Color.parseColor(BG))
                y = margin
                colX = margin
                colW = fullContentW
            }

            // Draw the slide image (or a placeholder) into a side column and narrow the text column.
            if (slide.image.isNotBlank()) {
                val bmp = loadBitmap(context, slide.image)
                val imgColW = ((fullContentW - gap) / 2f)
                val bandTop = margin
                val bandH = h - margin * 2
                val onLeft = slide.imageSide.equals("left", ignoreCase = true)
                val imgX = if (onLeft) margin else margin + imgColW + gap
                if (bmp != null) {
                    val scale = minOf(imgColW / bmp.width, bandH / bmp.height)
                    val dw = bmp.width * scale
                    val dh = bmp.height * scale
                    val left = imgX + (imgColW - dw) / 2f
                    val top = bandTop + (bandH - dh) / 2f
                    canvas.drawBitmap(bmp, null, RectF(left, top, left + dw, top + dh), Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG))
                    bmp.recycle()
                } else {
                    drawPlaceholder(canvas, imgX, bandTop, imgColW, bandH)
                }
                colX = if (onLeft) margin + imgColW + gap else margin
                colW = imgColW.toInt()
            }

            fun draw(text: String, size: Float, colorHex: String, bold: Boolean) {
                if (text.isBlank()) return
                val paint = TextPaint().apply {
                    color = Color.parseColor(colorHex)
                    textSize = size
                    isAntiAlias = true
                    typeface = if (bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
                }
                val layout = StaticLayout.Builder
                    .obtain(text, 0, text.length, paint, colW)
                    .setLineSpacing(6f, 1f)
                    .build()

                // Split the block line-by-line: a layout taller than one page (or than the space
                // remaining) is drawn as slices across as many continuation pages as needed, so
                // nothing is clipped.
                var line = 0
                val lineCount = layout.lineCount
                while (line < lineCount) {
                    val nextLineH = layout.getLineBottom(line) - layout.getLineTop(line)
                    // If the next line won't fit and we're not already at the top of a fresh page,
                    // break to a new page so no line is clipped.
                    if (y > margin && y + nextLineH > pageBottom) newPage()
                    val avail = pageBottom - y
                    val sliceTop = layout.getLineTop(line)
                    // Take as many lines as fit; always draw at least one to guarantee progress.
                    var end = line + 1
                    while (end < lineCount && (layout.getLineBottom(end) - sliceTop) <= avail) end++
                    val sliceBottom = layout.getLineBottom(end - 1)
                    val sliceH = (sliceBottom - sliceTop).toFloat()
                    canvas.save()
                    canvas.translate(colX, y)
                    canvas.clipRect(0f, 0f, colW.toFloat(), sliceH)
                    canvas.translate(0f, -sliceTop.toFloat())
                    layout.draw(canvas)
                    canvas.restore()
                    y += sliceH
                    line = end
                    if (line < lineCount) newPage()
                }
                y += 18f
            }

            drawSlide(slide, ::draw)
            doc.finishPage(page)
        }

        // Unique per-export name: two decks with the same slide count must not map to one file
        // (a second export could overwrite the first while a share target is still reading it).
        val file = File(context.cacheDir, "pervagans_deck_${System.currentTimeMillis()}.pdf")
        FileOutputStream(file).use { doc.writeTo(it) }
        doc.close()
        return file
    }

    /** Fetch + decode a slide image. Handles `data:` URIs inline and remote URLs via the cookie jar. */
    private fun loadBitmap(context: Context, src: String): Bitmap? = runCatching {
        if (src.startsWith("data:")) {
            val b64 = src.substringAfter("base64,", "")
            if (b64.isBlank()) return null
            val bytes = Base64.decode(b64, Base64.DEFAULT)
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        }
        val app = context.applicationContext as? PervagansApp ?: return null
        val req = Request.Builder().url(src).get().build()
        app.api.client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) return null
            val bytes = resp.body?.bytes() ?: return null
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        }
    }.getOrNull()

    /** A muted framed box with a caption, drawn when a slide image can't be loaded. */
    private fun drawPlaceholder(canvas: android.graphics.Canvas, x: Float, top: Float, wArg: Float, hArg: Float) {
        val rect = RectF(x, top, x + wArg, top + hArg)
        canvas.drawRoundRect(rect, 20f, 20f, Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor(PANEL)
            style = Paint.Style.FILL
        })
        canvas.drawRoundRect(rect, 20f, 20f, Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor(MUTED)
            style = Paint.Style.STROKE
            strokeWidth = 2f
        })
        val label = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor(MUTED)
            textSize = 22f
            textAlign = Paint.Align.CENTER
        }
        canvas.drawText("Image unavailable", rect.centerX(), rect.centerY(), label)
    }

    private inline fun drawSlide(slide: Slide, draw: (String, Float, String, Boolean) -> Unit) {
        if (slide.label.isNotBlank()) draw(slide.label.uppercase(), 22f, "#818CF8", true)
        if (slide.title.isNotBlank()) draw(slide.title, 46f, "#FFFFFF", true)
        if (slide.subtitle.isNotBlank()) draw(slide.subtitle, 26f, "#CBC8DC", false)
        slide.bullets.forEach { draw("•   $it", 24f, "#F5F4FB", false) }
        slide.stats.forEach { draw("${it.value}   —   ${it.label}", 28f, "#818CF8", true) }
        slide.items.forEach { draw("${it.title}${if (it.body.isNotBlank()) ": " + it.body else ""}", 22f, "#F5F4FB", false) }
        // Two-column layout (mirrors the on-screen viewer; previously dropped).
        if (slide.col1Title.isNotBlank()) draw(slide.col1Title, 24f, "#818CF8", true)
        slide.col1.forEach { draw("•   $it", 22f, "#F5F4FB", false) }
        if (slide.col2Title.isNotBlank()) draw(slide.col2Title, 24f, "#818CF8", true)
        slide.col2.forEach { draw("•   $it", 22f, "#F5F4FB", false) }
        // Table (header + rows; previously dropped).
        slide.table?.let { t ->
            if (t.header.isNotEmpty()) draw(t.header.joinToString("    |    "), 22f, "#CBC8DC", true)
            t.rows.forEach { row -> draw(row.joinToString("    |    "), 22f, "#F5F4FB", false) }
        }
        if (slide.quote.isNotBlank()) draw("“${slide.quote}”", 30f, "#FFFFFF", false)
        if (slide.attribution.isNotBlank()) draw("— ${slide.attribution}", 22f, "#9C95B8", false)
        if (slide.body.isNotBlank() && slide.bullets.isEmpty() && slide.items.isEmpty()) draw(slide.body, 24f, "#F5F4FB", false)
    }

    fun share(context: Context, file: File) {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "application/pdf"
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(intent, "Share presentation"))
    }
}
