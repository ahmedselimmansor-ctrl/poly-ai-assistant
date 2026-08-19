package com.pervagans.app.data.model

import kotlinx.serialization.Serializable

// ---- Presentation / deck models (mirror the web Deck/Slide shapes) ----

@Serializable
data class StatItem(val value: String = "", val label: String = "")

@Serializable
data class SlideItem(val title: String = "", val body: String = "", val emoji: String = "")

@Serializable
data class ChartPoint(val label: String = "", val value: Double = 0.0)

@Serializable
data class SlideTable(val header: List<String> = emptyList(), val rows: List<List<String>> = emptyList())

@Serializable
data class Slide(
    val layout: String = "bullets",
    val label: String = "",
    val title: String = "",
    val subtitle: String = "",
    val bullets: List<String> = emptyList(),
    val col1Title: String = "",
    val col1: List<String> = emptyList(),
    val col2Title: String = "",
    val col2: List<String> = emptyList(),
    val quote: String = "",
    val attribution: String = "",
    val stats: List<StatItem> = emptyList(),
    // Chart slides: the backend emits `chartData` (points) + `chartType` (bar |
    // column | line | area | pie | donut). The old `chart` field never matched
    // the wire key, so chart decks silently deserialized empty.
    val chartData: List<ChartPoint> = emptyList(),
    val chartType: String = "bar",
    val emoji: String = "",
    val body: String = "",
    val items: List<SlideItem> = emptyList(),
    val table: SlideTable? = null,
    val image: String = "",
    val imageSide: String = "right",
)

@Serializable
data class Deck(
    val id: String = "",
    val title: String = "",
    val theme: String = "aurora",
    val locale: String = "en",
    val prompt: String = "",
    val slides: List<Slide> = emptyList(),
    val createdAt: String = "",
    val updatedAt: String = "",
)

@Serializable
data class DeckJobStart(val jobId: String = "")

@Serializable
data class DeckJob(
    val phase: String = "structure",   // structure | images | saving | done | failed
    val error: String = "",
    val deck: Deck? = null,
    val deckId: String = "",
)

@Serializable
data class DeckSummary(
    val id: String = "",
    val title: String = "",
    val theme: String = "aurora",
    val locale: String = "en",
    val slideCount: Int = 0,
    val createdAt: String = "",
    val updatedAt: String = "",
)

@Serializable
data class DeckListResponse(val presentations: List<DeckSummary> = emptyList())

@Serializable
data class DeckGenRequest(
    val prompt: String,
    val slides: Int = 8,
    val theme: String = "aurora",
    val locale: String = "en",
)
