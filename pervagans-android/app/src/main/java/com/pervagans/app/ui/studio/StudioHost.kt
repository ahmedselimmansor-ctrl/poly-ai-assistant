package com.pervagans.app.ui.studio

import androidx.compose.runtime.Composable

/** Routes a studio id to its full screen. */
@Composable
fun StudioHost(id: String, onBack: () -> Unit) {
    when (id) {
        "image" -> ImageStudioScreen(onBack)
        "presentation" -> PresentationScreen(onBack)
        else -> ImageStudioScreen(onBack)
    }
}
