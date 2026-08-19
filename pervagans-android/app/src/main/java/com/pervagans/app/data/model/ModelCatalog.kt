package com.pervagans.app.data.model

/** A selectable chat model. Mirrors the web `TEXT_MODELS` catalog + `PLAN_MODELS` gate. */
data class ChatModel(
    val id: String,
    val name: String,
    val brand: String,   // anthropic | google | openai | deepseek | alibaba | zhipu
    val minPlan: String, // free | pro | max
    val vision: Boolean = false,
)

object ModelCatalog {
    val PLAN_ORDER = listOf("free", "pro", "max")

    val MODELS = listOf(
        // The whole Qwen 3.7/3.8 line is natively vision-language (Alibaba Model
        // Studio lists Image input for flash/plus/max alike), so Flash gives the
        // FREE tier image input. Mirrors llm.visionModels in the backend, which
        // is what actually gates the multimodal request body.
        ChatModel("qwen-3.7-flash", "Qwen 3.7 Flash", "alibaba", "free", vision = true),
        ChatModel("gemini-3.1-pro", "Gemini Pro 3.1", "google", "pro", vision = true),
        ChatModel("qwen-3.7-plus", "Qwen 3.7 Plus", "alibaba", "pro", vision = true),
        ChatModel("qwen-3.8-max", "Qwen 3.8 Max", "alibaba", "pro", vision = true),
        ChatModel("opus-5", "Claude Opus 5", "anthropic", "max", vision = true),
        ChatModel("sonnet-5", "Claude Sonnet 5", "anthropic", "max", vision = true),
        ChatModel("gpt-5.6-sol", "GPT 5.6 Sol", "openai", "max"),
        ChatModel("gpt-5.6-terra", "GPT 5.6 Terra", "openai", "max"),
        // Pro, not Max: Luna is the only OpenAI id below Max, and the only
        // vision-capable one there. Mirrors proModels in
        // backend/internal/billing/plans.go, which is the real gate.
        ChatModel("gpt-5.6-luna", "GPT 5.6 Luna", "openai", "pro", vision = true),
        // Moved from "max" to "pro" alongside gpt-5.6-luna; mirrors proModels in
        // backend/internal/billing/plans.go, which is the tier authority.
        ChatModel("grok-4.5", "Grok 4.5", "xai", "pro"),
    )

    /**
     * Retired text models kept ONLY so [byId] can still resolve a display name
     * for chat rows persisted before the model was dropped (e.g. "regenerate"
     * on an old message, or a usage/ledger row). They are never offered as a
     * new choice: absent from [MODELS], [DEFAULT_ID], and every picker that
     * iterates [MODELS]. Mirrors the historical-lookup-only role that
     * `VIDEO_MODELS` plays for `findModelById` in apps/web/app/lib/models.ts.
     *
     * gemini-3.1-flash-lite ("Gemini Flash Lite 3.1") was replaced as the
     * free/anonymous default by qwen-3.7-flash. Its unrelated IMAGE sibling
     * gemini-3.1-flash-lite-image ("Nano Banana 2 Lite") is a separate model
     * and lives on, unaffected, in [IMAGE_MODELS].
     *
     * opus-4.8, gpt-5.5, and qwen-3.7-max were also retired in the tier
     * restructure that merged Plus + old-Pro + Max into a single Max tier
     * (opus-4.8 -> opus-5, gpt-5.5 -> gpt-5.6-luna, qwen-3.7-max -> qwen-3.8-max).
     *
     * deepseek-v4-pro and deepseek-v4-flash-0731 were pulled from the Pro tier
     * with no successor: the DeepSeek family is no longer offered at all. Their
     * DashScope routing stays intact on the backend, so regenerating an old
     * DeepSeek thread still reaches a real provider.
     */
    val RETIRED_MODELS = listOf(
        ChatModel("gemini-3.1-flash-lite", "Gemini Flash Lite 3.1", "google", "free"),
        ChatModel("opus-4.8", "Claude Opus 4.8", "anthropic", "max", vision = true),
        ChatModel("gpt-5.5", "GPT 5.5", "openai", "max", vision = true),
        ChatModel("qwen-3.7-max", "Qwen 3.7 Max", "alibaba", "pro", vision = true),
        ChatModel("deepseek-v4-pro", "DeepSeek V4 Pro", "deepseek", "pro"),
        ChatModel("deepseek-v4-flash-0731", "DeepSeek V4 Flash", "deepseek", "pro"),
        ChatModel("glm-5.2", "GLM 5.2", "zhipu", "pro"),
    )

    /** Default selection: the only model an anon/free user can run. */
    const val DEFAULT_ID = "qwen-3.7-flash"

    /**
     * Image-generation models (Image studio). Only the first is free; every
     * other entry requires Max after the Plus+old-Pro+Max tier merge.
     * qwen-image-3.0-pro sits alongside its sibling qwen-image-2.0-pro
     * (which stays; this is an addition, not a replacement).
     */
    val IMAGE_MODELS = listOf(
        ChatModel("gemini-3.1-flash-lite-image", "Nano Banana 2 Lite", "google", "free"),
        ChatModel("gemini-3.1-flash-image", "Nano Banana 2", "google", "max"),
        ChatModel("wan2.7-image-pro", "Wan 2.7 Image Pro", "alibaba", "max"),
        ChatModel("qwen-image-2.0-pro", "Qwen Image 2.0 Pro", "alibaba", "max"),
        ChatModel("qwen-image-3.0-pro", "Qwen Image 3.0 Pro", "alibaba", "max"),
        ChatModel("z-image-turbo", "Z-Image Turbo", "alibaba", "max"),
        ChatModel("gemini-3-pro-image", "Nano Banana Pro", "google", "max"),
        ChatModel("gpt-image-2", "GPT Image 2", "openai", "max"),
        ChatModel("gpt-image-1.5", "GPT Image 1.5", "openai", "max"),
        ChatModel("grok-imagine-image-quality", "Grok Imagine Quality", "xai", "max"),
        ChatModel("grok-imagine-image", "Grok Imagine", "xai", "max"),
    )
    const val DEFAULT_IMAGE_ID = "gemini-3.1-flash-lite-image"

    fun imageById(id: String): ChatModel? = IMAGE_MODELS.firstOrNull { it.id == id }

    /**
     * Resolves a currently-selectable model OR a [RETIRED_MODELS] entry, so
     * historical chat rows tagged with a dropped model id still get a real
     * display name instead of a raw id string.
     */
    fun byId(id: String): ChatModel? =
        MODELS.firstOrNull { it.id == id } ?: RETIRED_MODELS.firstOrNull { it.id == id }

    /** Whether chat [modelId] can take image (vision) attachments. Mirrors web's VISION_MODELS. */
    fun supportsVision(modelId: String): Boolean = byId(modelId)?.vision == true

    /**
     * Vision-capable model to switch to when the user attaches an image on a
     * non-vision model. Prefers the SAME brand family (so an OpenAI user stays on
     * OpenAI), else falls back. Mirrors web's `pickVisionModel`.
     *
     * The fallback is gpt-5.6-luna, NOT opus-5. Every brand except xai now has an
     * in-family vision model, so only Grok reaches it — and grok-4.5 is a PRO
     * model, so falling back to the MAX-tier opus-5 would switch a Pro user to a
     * model their plan does not grant and earn a 402 on send. Matches the `grok`
     * case in the backend's visionModelFor.
     */
    fun pickVisionModel(currentId: String): String {
        val brand = byId(currentId)?.brand
        if (brand != null) {
            MODELS.firstOrNull { it.vision && it.brand == brand }?.let { return it.id }
        }
        return "gpt-5.6-luna"
    }

    private fun rank(plan: String): Int =
        PLAN_ORDER.indexOf(plan.lowercase()).let { if (it < 0) 0 else it }

    /** Whether a user on [plan] can use chat [modelId]. Fail-open for unknown ids (matches backend). */
    fun allows(plan: String, modelId: String): Boolean {
        val m = byId(modelId) ?: return true
        return rank(plan) >= rank(m.minPlan)
    }

    /** Whether a user on [plan] can use image [modelId]. Resolves against IMAGE_MODELS (not the chat list). */
    fun allowsImage(plan: String, modelId: String): Boolean {
        val m = imageById(modelId) ?: return true
        return rank(plan) >= rank(m.minPlan)
    }

    /** Lowest tier that unlocks chat [modelId], capitalised (for the upgrade nudge). */
    fun minPlanLabel(modelId: String): String =
        (byId(modelId)?.minPlan ?: "free").replaceFirstChar { it.uppercase() }

    /** Lowest tier that unlocks image [modelId], capitalised. */
    fun imageMinPlanLabel(modelId: String): String =
        (imageById(modelId)?.minPlan ?: "free").replaceFirstChar { it.uppercase() }
}
