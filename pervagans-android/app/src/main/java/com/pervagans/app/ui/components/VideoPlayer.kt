package com.pervagans.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView
import com.pervagans.app.PervagansApp
import com.pervagans.app.ui.theme.PervagansTheme

/**
 * Coordinates single-active-playback across every mounted [VideoPlayer] (e.g. a scrollable list of
 * generated video clips). Each player claims [active] with its own id when it starts; any other player
 * observing a claim it doesn't own resets itself to its poster — releasing its [ExoPlayer]/MediaCodec
 * decoder and stopping its audio. That caps live decoders at one and prevents overlapping soundtracks
 * even when a long list of clips is scrolled through and tapped in quick succession.
 */
private object PlaybackCoordinator {
    val active = mutableStateOf(0L)
    private var counter = 0L
    fun nextId(): Long = ++counter
}

/**
 * Plays an authenticated media URL (streams through the app's cookie-jar OkHttp).
 *
 * Thumbnail-first by default ([autoPlay] = false): for list usage (e.g. a scrollable list of
 * generated video clips) we render a lightweight poster + play button and only build/prepare the
 * [ExoPlayer] — and with it a MediaCodec decoder — once the user taps play. A list of several
 * rendered clips would otherwise instantiate many decoders at once and starve the codec pool /
 * overlap audio. Single-result screens pass autoPlay = true to skip the poster and play immediately.
 */
@OptIn(UnstableApi::class)
@Composable
fun VideoPlayer(url: String, modifier: Modifier = Modifier, autoPlay: Boolean = false) {
    // Stable id for this player instance so the coordinator can tell whose claim is live.
    val id = remember(url) { PlaybackCoordinator.nextId() }
    // Only instantiate the player once we're actually playing — autoPlay starts there directly.
    var playing by remember(url) { mutableStateOf(autoPlay) }

    // autoPlay screens still claim the active slot so any list player they're mounted beside yields.
    LaunchedEffect(id, autoPlay) {
        if (autoPlay) PlaybackCoordinator.active.value = id
    }
    // When another player becomes the active one, fall back to the poster: this tears down our
    // VideoSurface (releasing the ExoPlayer + decoder) so only a single stream is ever live.
    LaunchedEffect(PlaybackCoordinator.active.value) {
        if (playing && PlaybackCoordinator.active.value != id) playing = false
    }

    if (!playing) {
        VideoPoster(
            modifier = modifier,
            onPlay = {
                PlaybackCoordinator.active.value = id
                playing = true
            },
        )
        return
    }

    VideoSurface(url = url, modifier = modifier)
}

/** Poster/frame stand-in shown before playback, with a tap target that builds the real player. */
@Composable
private fun VideoPoster(modifier: Modifier, onPlay: () -> Unit) {
    val extra = PervagansTheme.extra
    Box(
        modifier = modifier
            .background(extra.surface2)
            .clickable(onClick = onPlay),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .size(56.dp)
                .clip(CircleShape)
                .background(extra.primary),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = Icons.Filled.PlayArrow,
                contentDescription = "Play",
                tint = Color.White,
                modifier = Modifier.size(32.dp),
            )
        }
    }
}

/** The live ExoPlayer + PlayerView surface, lifecycle-aware so a backgrounded app frees its decoder. */
@OptIn(UnstableApi::class)
@Composable
private fun VideoSurface(url: String, modifier: Modifier) {
    val context = LocalContext.current
    val app = context.applicationContext as PervagansApp
    // Playback failure (403/expired cookie/network drop) surfaces a retry overlay instead of a frozen
    // black surface. Reset whenever the url changes since a recycled slot may point at a new clip.
    var hasError by remember(url) { mutableStateOf(false) }
    val exo = remember(url) {
        ExoPlayer.Builder(context)
            .setMediaSourceFactory(DefaultMediaSourceFactory(OkHttpDataSource.Factory(app.api.client)))
            .build()
            .apply {
                setMediaItem(MediaItem.fromUri(url))
                repeatMode = Player.REPEAT_MODE_OFF
                prepare()
                playWhenReady = true
            }
    }
    DisposableEffect(url) {
        onDispose { exo.release() }
    }
    // Listen for playback errors so an unauthorized/expired stream shows a retry affordance rather
    // than silently freezing on the last decoded frame (or a black surface if none decoded).
    DisposableEffect(exo) {
        val listener = object : Player.Listener {
            override fun onPlayerError(error: PlaybackException) {
                hasError = true
            }
        }
        exo.addListener(listener)
        onDispose { exo.removeListener(listener) }
    }
    // Lifecycle-aware: pause when the app is backgrounded so we don't hold a decoder + audio focus
    // off-screen, and resume on foreground only if we were actually playing when we were stopped
    // (so a clip the user had paused stays paused).
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner, exo) {
        var wasPlaying = false
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_STOP -> {
                    wasPlaying = exo.isPlaying
                    exo.pause()
                }
                Lifecycle.Event.ON_START -> {
                    if (wasPlaying) exo.play()
                }
                else -> {}
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }
    Box(modifier = modifier) {
        // Re-bind in update() so that when a recycled PlayerView is reused for a different url
        // (Compose reuses composable slots in a LazyColumn) it points at the current, live player
        // rather than a released one — otherwise the surface stays black / frozen.
        AndroidView(
            factory = { ctx -> PlayerView(ctx).apply { useController = true } },
            update = { it.player = exo },
            onRelease = { it.player = null },
            modifier = Modifier.fillMaxSize(),
        )
        if (hasError) {
            VideoErrorOverlay(
                onRetry = {
                    hasError = false
                    exo.prepare()
                    exo.playWhenReady = true
                },
            )
        }
    }
}

/** Scrim + tap-to-retry shown over a surface whose playback failed (403/expired cookie/network). */
@Composable
private fun VideoErrorOverlay(onRetry: () -> Unit) {
    val extra = PervagansTheme.extra
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(extra.panelSolid.copy(alpha = 0.88f))
            .clickable(onClick = onRetry),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
            modifier = Modifier.padding(16.dp),
        ) {
            Icon(
                imageVector = Icons.Filled.Refresh,
                contentDescription = "Retry",
                tint = MaterialTheme.colorScheme.error,
                modifier = Modifier.size(40.dp),
            )
            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = "Playback failed",
                color = MaterialTheme.colorScheme.onSurface,
                fontSize = 15.sp,
            )
            Text(
                text = "Tap to retry",
                color = extra.muted,
                fontSize = 13.sp,
            )
        }
    }
}
