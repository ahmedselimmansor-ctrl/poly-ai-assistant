package com.pervagans.app.data

import com.pervagans.app.data.model.Deck
import com.pervagans.app.data.model.DeckGenRequest
import com.pervagans.app.data.model.DeckJob
import com.pervagans.app.data.model.DeckJobStart
import com.pervagans.app.data.model.DeckListResponse
import com.pervagans.app.data.model.DeckSummary

class DecksRepository(private val api: ApiClient) {

    /** Kick off async deck generation → returns a jobId to poll. */
    suspend fun generate(prompt: String, slides: Int, theme: String, locale: String): String =
        api.postJson<DeckGenRequest, DeckJobStart>(
            "/api/presentations/generate",
            DeckGenRequest(prompt = prompt, slides = slides, theme = theme, locale = locale),
        ).jobId

    suspend fun jobStatus(jobId: String): DeckJob {
        val j = api.getJson<DeckJob>("/api/presentations/jobs/$jobId")
        return if (j.deck != null) j.copy(deck = absDeck(j.deck)) else j
    }

    suspend fun list(): List<DeckSummary> =
        api.getJson<DeckListResponse>("/api/presentations").presentations

    suspend fun get(id: String): Deck = absDeck(api.getJson("/api/presentations/$id"))

    suspend fun delete(id: String) = api.deleteNoParse("/api/presentations/$id")

    private fun absDeck(d: Deck): Deck = d.copy(
        slides = d.slides.map { s ->
            s.copy(image = if (s.image.isBlank() || s.image.startsWith("http")) s.image else ApiClient.ORIGIN + s.image)
        },
    )
}
