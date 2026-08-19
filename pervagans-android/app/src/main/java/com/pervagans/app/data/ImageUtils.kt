package com.pervagans.app.data

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import java.io.ByteArrayOutputStream

data class ProcessedImage(val mime: String, val base64: String)

object ImageUtils {
    /** Decode, downscale to [maxDim], JPEG-compress and base64-encode (raw, no data: prefix). */
    fun process(context: Context, uri: Uri, maxDim: Int = 1280): ProcessedImage? = try {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
            null
        } else {
            var sample = 1
            val larger = maxOf(bounds.outWidth, bounds.outHeight)
            while (larger / sample > maxDim) sample *= 2
            val opts = BitmapFactory.Options().apply { inSampleSize = sample }
            var bmp = context.contentResolver.openInputStream(uri)?.use {
                BitmapFactory.decodeStream(it, null, opts)
            }
            if (bmp == null) {
                null
            } else {
                val big = maxOf(bmp.width, bmp.height)
                if (big > maxDim) {
                    val scale = maxDim.toFloat() / big
                    bmp = Bitmap.createScaledBitmap(
                        bmp,
                        (bmp.width * scale).toInt().coerceAtLeast(1),
                        (bmp.height * scale).toInt().coerceAtLeast(1),
                        true,
                    )
                }
                val out = ByteArrayOutputStream()
                bmp.compress(Bitmap.CompressFormat.JPEG, 85, out)
                ProcessedImage("image/jpeg", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP))
            }
        }
    } catch (_: Throwable) {
        null
    }
}
