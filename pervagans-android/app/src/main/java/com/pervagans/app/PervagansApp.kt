package com.pervagans.app

import android.app.Application
import coil.Coil
import coil.ImageLoader
import com.pervagans.app.data.ApiClient
import com.pervagans.app.data.AuthRepository
import com.pervagans.app.data.ChatRepository
import com.pervagans.app.data.DecksRepository
import com.pervagans.app.data.MediaRepository
import com.pervagans.app.data.SettingsStore

/** Tiny service locator — repositories are read by ViewModels via the Application. */
class PervagansApp : Application() {
    val api: ApiClient by lazy { ApiClient(this) }
    val authRepo: AuthRepository by lazy { AuthRepository(api) }
    val chatRepo: ChatRepository by lazy { ChatRepository(api) }
    val mediaRepo: MediaRepository by lazy { MediaRepository(api) }
    val decksRepo: DecksRepository by lazy { DecksRepository(api) }
    val settings: SettingsStore by lazy { SettingsStore(this) }

    override fun onCreate() {
        super.onCreate()
        // Route Coil image loads through our cookie-jar OkHttp so authenticated
        // media URLs (https://pervagans.com/api/backend/api/media/…) load correctly.
        Coil.setImageLoader(ImageLoader.Builder(this).okHttpClient(api.client).build())
    }
}
