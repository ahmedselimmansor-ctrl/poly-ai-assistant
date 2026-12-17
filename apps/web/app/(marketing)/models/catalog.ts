// Marketing catalog for the public per-model landing pages (/models + /models/[slug]).
//
// This is the programmatic-SEO surface: one templated landing page per model
// Poly AI Assistant offers, each targeting the long-tail searches around that model
// ("<model> online", "<model> free", "<model> alternative"). Grounded in the
// real Poly AI Assistant: thirteen leading text models you can chat with and
// switch between freely on one shared credit pool, plus built-in image
// generation. Copy is carried in English and Arabic so the same data can drive an
// Arabic locale variant next.

// "video" stays a legal ModelType even though MODELS below no longer has any
// video-type entries (video generation was removed). The /ar mirror pages
// (app/ar/models/*, owned by another agent) import this type and switch on
// "video" in their own local maps; narrowing the union here would break their
// compilation. modelsByType("video") now simply always returns [].
export type ModelType = "chat" | "image" | "video";
export type PlanTier = "free" | "pro" | "max";

export type ModelEntry = {
  slug: string;        // URL segment, e.g. "claude-opus-4-8"
  id: string;          // real model id from app/lib/models.ts
  name: string;
  maker: string;       // company behind the model
  type: ModelType;
  plan: PlanTier;      // lowest Poly AI Assistant plan that unlocks it
  taglineEn: string;
  taglineAr: string;
  introEn: string;
  introAr: string;
  bestForEn: string[];
  bestForAr: string[];
  highlightsEn: string[];
  highlightsAr: string[];
  // Curated capability chips, mirrored 1:1 from app/lib/models.ts `pills` so the
  // marketing cards + [slug] hero surface the same PHOTOREAL/HD/REASONING tags
  // the in-app model picker shows, and never drift out of sync with it.
  pills: { en: string[]; ar: string[] };
};

const PLAN_LABEL: Record<PlanTier, { en: string; ar: string }> = {
  free: { en: "Free & up", ar: "مجانًا فأعلى" },
  pro: { en: "Pro & up", ar: "Pro فأعلى" },
  max: { en: "Max", ar: "Max" },
};

export function planLabel(plan: PlanTier, locale: "en" | "ar" = "en"): string {
  return PLAN_LABEL[plan][locale];
}

export const TYPE_LABEL: Record<ModelType, { en: string; ar: string }> = {
  chat: { en: "Text model", ar: "نموذج نصّي" },
  image: { en: "Image model", ar: "نموذج صور" },
  video: { en: "Video model", ar: "نموذج فيديو" },
};

export const MODELS: ModelEntry[] = [
  // ── Text ───────────────────────────────────────────────────────────────
  {
    // Replaces the retired Gemini Flash Lite 3.1 as the Free/anonymous-default
    // text model (see RETIRED_TEXT_MODELS in app/lib/models.ts). Old
    // /models/gemini-3-1-flash-lite links now redirect here (see the
    // redirects() rules in next.config.mjs). An in-page redirect for a slug
    // outside generateStaticParams's list was verified live to silently
    // 200 soft-404 instead, so this MUST live in next.config.mjs, not here.
    slug: "qwen-3-7-flash", id: "qwen-3.7-flash", name: "Qwen 3.7 Flash", maker: "Alibaba",
    type: "chat", plan: "free",
    taglineEn: "Alibaba's fast entry model, free for everyone.",
    taglineAr: "نموذج Alibaba السريع للبداية، مجاني للجميع.",
    introEn: "Qwen 3.7 Flash from Alibaba is the fast, lightweight model that powers the Poly AI Assistant Free plan: it is the model logged-out visitors try first, and the one every Free account can chat with. It is naturally strong in Arabic and English alike, so even on the free tier chat in both languages feels native, then upgrade to unlock the other twelve text models. Everything runs on one shared credit pool.",
    introAr: "Qwen 3.7 Flash من Alibaba هو النموذج السريع والخفيف الذي يشغّل خطة Poly AI Assistant المجانية: وهو النموذج الذي يجرّبه الزوّار قبل تسجيل الدخول، والنموذج المتاح لكل حساب مجاني للتحدّث معه. وهو قوي بطبيعته في العربية والإنجليزية معًا، فتشعر أن المحادثة بأي من اللغتين طبيعية حتى في الخطة المجانية، ثم الترقية لفتح النماذج النصّية الاثني عشر الأخرى. وكل ذلك يعمل على رصيد credits مشترك واحد.",
    bestForEn: ["Trying Poly AI Assistant for free", "Fast everyday chat", "Arabic and English chat on the free tier", "Getting started with no card"],
    bestForAr: ["تجربة Poly AI Assistant مجانًا", "المحادثة اليومية السريعة", "المحادثة بالعربية والإنجليزية في الخطة المجانية", "البدء دون بطاقة ائتمان"],
    highlightsEn: ["Free for everyone, no credit card", "Strong Arabic support", "Fast, lightweight responses"],
    highlightsAr: ["مجاني للجميع دون بطاقة", "دعم عربي قوي", "ردود سريعة وخفيفة"],
    pills: { en: ["FAST"], ar: ["سريع"] },
  },
  {
    // Replaces the retired Claude Opus 4.8 as Anthropic's flagship (see
    // RETIRED_TEXT_MODELS in app/lib/models.ts). Old /models/claude-opus-4-8
    // links now redirect here, see next.config.mjs.
    slug: "claude-opus-5", id: "opus-5", name: "Claude Opus 5", maker: "Anthropic",
    type: "chat", plan: "max",
    taglineEn: "Anthropic's newest flagship, for the hardest problems.",
    taglineAr: "أحدث نماذج Anthropic الرائدة، لأصعب المسائل.",
    introEn: "Claude Opus 5 is Anthropic's newest flagship model, the top of the Max plan's Claude lineup. In Poly AI Assistant you can chat with Opus 5 for deep reasoning, long-form writing and complex coding, switch to a faster model the moment you no longer need that much horsepower, and ground it on your own documents inside a Project. It shares the same credit pool as every other model.",
    introAr: "Claude Opus 5 هو أحدث نماذج Anthropic الرائدة، وأعلى تشكيلة Claude ضمن خطة Max. في Poly AI Assistant يمكنك التحدّث مع Opus 5 للاستدلال العميق والكتابة الطويلة والبرمجة المعقّدة، والتبديل إلى نموذج أسرع عندما لا تحتاج إلى كل هذه القوة، وبناؤه على مستنداتك داخل Project. يشارك رصيد الـ credits المشترك نفسه مثل أي نموذج آخر.",
    bestForEn: ["Hard reasoning and multi-step analysis", "Long, structured documents", "Complex coding and refactors", "Work in Projects that must not slip"],
    bestForAr: ["الاستدلال الصعب والتحليل متعدّد الخطوات", "المستندات الطويلة المنظَّمة", "البرمجة المعقّدة وإعادة الهيكلة", "العمل في الـ Projects الذي لا يُسمح فيه بالأخطاء"],
    highlightsEn: ["Anthropic's newest flagship", "Excellent at following detailed instructions", "Strong long-context comprehension"],
    highlightsAr: ["أحدث رائدات Anthropic", "ممتاز في اتّباع التعليمات التفصيلية", "فهم قوي للسياق الطويل"],
    pills: { en: ["FRONTIER", "REASONING"], ar: ["متقدّم", "استدلال"] },
  },
  {
    slug: "claude-sonnet-5", id: "sonnet-5", name: "Claude Sonnet 5", maker: "Anthropic",
    type: "chat", plan: "max",
    taglineEn: "Frontier-class quality at a much faster pace.",
    taglineAr: "جودة من الفئة المتقدّمة بسرعة أكبر بكثير.",
    introEn: "Claude Sonnet 5 is Anthropic's newest fast-frontier model: it runs faster than Opus 5 while landing close to it on quality, so you rarely have to trade speed for smarts. In Poly AI Assistant you can make it your default, step up to Opus 5 only for the very hardest tasks, and ground it on your own documents inside a Project. It shares the same credit pool as every other model and is part of the Max plan.",
    introAr: "Claude Sonnet 5 هو أحدث نماذج Anthropic السريعة من الفئة المتقدّمة: يعمل أسرع من Opus 5 وفي الوقت نفسه قريب منه جدًا في الجودة، فنادرًا ما تضطر إلى المفاضلة بين السرعة والذكاء. في Poly AI Assistant يمكنك جعله نموذجك الافتراضي، والانتقال إلى Opus 5 فقط في أصعب المهام فعلًا، وبناؤه على مستنداتك داخل Project. يشارك رصيد الـ credits المشترك نفسه مثل أي نموذج آخر، وهو ضمن خطة Max.",
    bestForEn: ["Fast frontier-level reasoning", "Everyday work that still needs depth", "Complex coding at speed", "Work in Projects on your documents"],
    bestForAr: ["استدلال سريع بمستوى متقدّم", "العمل اليومي الذي لا يزال يحتاج إلى عمق", "البرمجة المعقّدة بسرعة", "العمل في الـ Projects على مستنداتك"],
    highlightsEn: ["Near-Opus quality, much faster", "Excellent instruction following", "Strong long-context comprehension"],
    highlightsAr: ["جودة قريبة من Opus وأسرع بكثير", "اتّباع ممتاز للتعليمات", "فهم قوي للسياق الطويل"],
    pills: { en: ["FRONTIER", "FAST"], ar: ["متقدّم", "سريع"] },
  },
  {
    slug: "gpt-5-6-sol", id: "gpt-5.6-sol", name: "GPT 5.6 Sol", maker: "OpenAI",
    type: "chat", plan: "max",
    taglineEn: "OpenAI's newest flagship, tuned for deep reasoning.",
    taglineAr: "أحدث نماذج OpenAI الرائدة، مضبوط للاستدلال العميق.",
    introEn: "GPT 5.6 Sol is OpenAI's newest flagship, the \"Sol\" variant tuned for deep, careful reasoning on the problems that need it most. Use it in Poly AI Assistant for hard analysis, multi-step math and research with cited answers, then switch to a faster model the moment a task no longer needs that depth. It runs on the same shared credit pool as every other model and is part of the Max plan.",
    introAr: "GPT 5.6 Sol هو أحدث نماذج OpenAI الرائدة، نسخة \"Sol\" المضبوطة للاستدلال العميق والدقيق في المسائل التي تحتاج إليه أكثر. استخدمه في Poly AI Assistant للتحليل الصعب والرياضيات متعدّدة الخطوات والبحث بإجابات مرفقة بمصادر، ثم بدّل إلى نموذج أسرع في اللحظة التي لا تحتاج فيها المهمة إلى هذا العمق. يعمل على رصيد الـ credits المشترك نفسه مثل باقي النماذج، وهو ضمن خطة Max.",
    bestForEn: ["Deep, multi-step reasoning", "Hard math and analysis", "Web search and deep research", "Careful, cited answers"],
    bestForAr: ["الاستدلال العميق متعدّد الخطوات", "الرياضيات والتحليل الصعب", "البحث على الويب والبحث المعمّق", "إجابات دقيقة مرفقة بمصادر"],
    highlightsEn: ["Top-tier deep reasoning", "Strong on hard problems", "Cited deep-research answers"],
    highlightsAr: ["استدلال عميق من الطراز الأول", "قوي في المسائل الصعبة", "إجابات بحث معمّق مرفقة بمصادر"],
    pills: { en: ["FRONTIER", "REASONING"], ar: ["متقدّم", "استدلال"] },
  },
  {
    slug: "gpt-5-6-terra", id: "gpt-5.6-terra", name: "GPT 5.6 Terra", maker: "OpenAI",
    type: "chat", plan: "max",
    taglineEn: "The fast, grounded GPT 5.6 for everyday work with tools.",
    taglineAr: "نموذج GPT 5.6 السريع والراسخ للعمل اليومي بالأدوات.",
    introEn: "GPT 5.6 Terra is the fast, grounded sibling of GPT 5.6 Sol: the \"Terra\" variant trades a little raw depth for speed, which makes it ideal for high-volume everyday work with web search and tools. In Poly AI Assistant you can switch between Terra and Sol mid-chat to trade speed for depth, with cited answers on tap. It shares the same credit pool as every other model and is part of the Max plan.",
    introAr: "GPT 5.6 Terra هو الشقيق السريع والراسخ لـ GPT 5.6 Sol: نسخة \"Terra\" تتنازل عن قليل من العمق مقابل السرعة، ما يجعلها مثالية للعمل اليومي الكثيف مع البحث على الويب والأدوات. في Poly AI Assistant يمكنك التبديل بين Terra و Sol في منتصف المحادثة للموازنة بين السرعة والعمق، مع إجابات مرفقة بمصادر جاهزة. يشارك رصيد الـ credits المشترك نفسه مثل أي نموذج آخر، وهو ضمن خطة Max.",
    bestForEn: ["Fast everyday reasoning", "High-volume work with tools", "Web search with citations", "Drafting and rewrites"],
    bestForAr: ["استدلال يومي سريع", "العمل الكثيف بالأدوات", "بحث على الويب بمصادر", "الصياغة وإعادة الصياغة"],
    highlightsEn: ["Quick responses", "Grounded, tool-ready answers", "Great speed-to-quality balance"],
    highlightsAr: ["ردود سريعة", "إجابات راسخة جاهزة للأدوات", "توازن ممتاز بين السرعة والجودة"],
    pills: { en: ["FAST", "TOOLS"], ar: ["سريع", "أدوات"] },
  },
  {
    // Replaces the retired GPT 5.5, carrying forward its vision-capable role
    // in the GPT 5.6 family (see RETIRED_TEXT_MODELS in app/lib/models.ts).
    // Old /models/gpt-5-5 links now redirect here, see next.config.mjs.
    slug: "gpt-5-6-luna", id: "gpt-5.6-luna", name: "GPT 5.6 Luna", maker: "OpenAI",
    type: "chat", plan: "pro",
    taglineEn: "The vision-capable GPT 5.6, for images, tools and research.",
    taglineAr: "نموذج GPT 5.6 القادر على الرؤية، للصور والأدوات والبحث.",
    introEn: "GPT 5.6 Luna is the vision-capable member of OpenAI's GPT 5.6 family, and the one to reach for when a task needs image understanding, web search or deep research. In Poly AI Assistant you can hand it screenshots, photos and documents alongside your questions, then switch to Sol or Terra mid-conversation the moment a task no longer needs vision. It shares the same credit pool as every other model and is included from the Pro plan up.",
    introAr: "GPT 5.6 Luna هو عضو عائلة GPT 5.6 القادر على الرؤية، وهو الخيار المناسب عندما تحتاج المهمة إلى فهم الصور أو البحث على الويب أو البحث المعمّق. في Poly AI Assistant يمكنك تزويده بلقطات الشاشة والصور والمستندات مع أسئلتك، ثم التبديل إلى Sol أو Terra في منتصف المحادثة عندما لا تحتاج المهمة إلى الرؤية. يشارك رصيد الـ credits المشترك نفسه مثل أي نموذج آخر، وهو متاح ابتداءً من خطة Pro.",
    bestForEn: ["Image understanding (vision)", "Web search and deep research", "Everyday work with tools", "Broad knowledge questions"],
    bestForAr: ["فهم الصور (الرؤية)", "البحث على الويب والبحث المعمّق", "العمل اليومي بالأدوات", "أسئلة المعرفة الواسعة"],
    highlightsEn: ["Strong multimodal vision", "Cited deep-research answers", "Part of the GPT 5.6 family"],
    highlightsAr: ["رؤية متعدّدة الوسائط قوية", "إجابات بحث معمّق مرفقة بمصادر", "جزء من عائلة GPT 5.6"],
    pills: { en: ["VISION", "TOOLS"], ar: ["رؤية", "أدوات"] },
  },
  {
    slug: "gemini-3-1-pro", id: "gemini-3.1-pro", name: "Gemini Pro 3.1", maker: "Google",
    type: "chat", plan: "pro",
    taglineEn: "Google's long-context multimodal model, on the Pro plan.",
    taglineAr: "نموذج Google متعدّد الوسائط بسياق طويل، ضمن خطة Pro.",
    introEn: "Gemini Pro 3.1 from Google is a multimodal model with a huge 1M-token context window, so it can take in whole books, long documents or large codebases in one pass. It is included from the Poly AI Assistant Pro plan ($20/mo), an easy way to work over big inputs, all on the same shared credit pool as every other model. Pair it with web search when you need cited, up-to-date answers.",
    introAr: "Gemini Pro 3.1 من Google نموذج متعدّد الوسائط بنافذة سياق ضخمة تصل إلى مليون توكن، فيمكنه استيعاب كتب كاملة أو مستندات طويلة أو قواعد كود كبيرة دفعة واحدة. وهو متاح ابتداءً من خطة Poly AI Assistant Pro (20$ شهريًا)، وهي طريقة سهلة للعمل على المدخلات الكبيرة، كل ذلك على رصيد الـ credits المشترك نفسه مثل أي نموذج آخر. استخدمه مع البحث على الويب عندما تحتاج إلى إجابات محدّثة مرفقة بمصادر.",
    bestForEn: ["Very long documents and books", "Large codebases in one pass", "Image understanding (vision)", "Pro-plan usage"],
    bestForAr: ["المستندات والكتب الطويلة جدًا", "قواعد الكود الكبيرة دفعة واحدة", "فهم الصور (الرؤية)", "الاستخدام ضمن خطة Pro"],
    highlightsEn: ["Huge 1M-token context", "Strong multimodal vision", "Included from Pro"],
    highlightsAr: ["سياق ضخم يصل إلى مليون توكن", "رؤية متعدّدة الوسائط قوية", "متاح ابتداءً من خطة Pro"],
    pills: { en: ["VISION", "REASONING"], ar: ["رؤية", "استدلال"] },
  },
  {
    // Sits alongside Qwen 3.8 Max below. Both are Pro-tier siblings, not a
    // replacement for one another.
    slug: "qwen-3-7-plus", id: "qwen-3.7-plus", name: "Qwen 3.7 Plus", maker: "Alibaba",
    type: "chat", plan: "pro",
    taglineEn: "Multilingual model with real strength in Arabic.",
    taglineAr: "نموذج متعدّد اللغات بقوة حقيقية في العربية.",
    introEn: "Qwen 3.7 Plus from Alibaba is a strong multilingual model and a natural fit for Arabic and English work, sitting alongside Qwen 3.8 Max in the Poly AI Assistant lineup. It is included from the Poly AI Assistant Pro plan, an easy starting point for anyone working in both languages, and its answers come back in the same clean, RTL-correct Arabic and English formatting every model in Poly AI Assistant shares.",
    introAr: "Qwen 3.7 Plus من Alibaba نموذج قوي متعدّد اللغات وملائم طبيعيًا للعمل بالعربية والإنجليزية، ويقف إلى جانب Qwen 3.8 Max في تشكيلة Poly AI Assistant. وهو متاح ابتداءً من خطة Poly AI Assistant Pro، ونقطة انطلاق سهلة لمن يعملون بالعربية والإنجليزية، وتعود إجاباته بالتنسيق النظيف نفسه الصحيح للعربية (من اليمين إلى اليسار) والإنجليزية الذي يشترك فيه كل نموذج في Poly AI Assistant.",
    bestForEn: ["Arabic and English tasks", "Chat and drafting in either language", "Everyday chat", "Pro-plan usage"],
    bestForAr: ["المهام بالعربية والإنجليزية", "المحادثة والصياغة بأي من اللغتين", "المحادثة اليومية", "الاستخدام ضمن خطة Pro"],
    highlightsEn: ["Strong Arabic support", "Broad language coverage", "Included from Pro"],
    highlightsAr: ["دعم عربي قوي", "تغطية لغوية واسعة", "متاح ابتداءً من خطة Pro"],
    pills: { en: ["MULTILINGUAL"], ar: ["متعدد اللغات"] },
  },
  {
    // Replaces the retired Qwen 3.7 Max (see RETIRED_TEXT_MODELS in
    // app/lib/models.ts). Old /models/qwen-3-7-max links now redirect here,
    // see next.config.mjs. Sits alongside Qwen 3.7 Plus above.
    slug: "qwen-3-8-max", id: "qwen-3.8-max", name: "Qwen 3.8 Max", maker: "Alibaba",
    type: "chat", plan: "pro",
    taglineEn: "Alibaba's newest multilingual model, with real strength in Arabic.",
    taglineAr: "أحدث نماذج Alibaba متعدّدة اللغات، بقوة حقيقية في العربية.",
    introEn: "Qwen 3.8 Max from Alibaba is the newest generation of Alibaba's strong multilingual model, a natural fit for Arabic and English work. It is included from the Poly AI Assistant Pro plan, an easy starting point for anyone working in both languages, and its answers come back in the same clean, RTL-correct Arabic and English formatting every model in Poly AI Assistant shares.",
    introAr: "Qwen 3.8 Max من Alibaba هو الجيل الأحدث من نموذج Alibaba القوي متعدّد اللغات، وملائم طبيعيًا للعمل بالعربية والإنجليزية. وهو متاح ابتداءً من خطة Poly AI Assistant Pro، ونقطة انطلاق سهلة لمن يعملون بالعربية والإنجليزية، وتعود إجاباته بالتنسيق النظيف نفسه الصحيح للعربية (من اليمين إلى اليسار) والإنجليزية الذي يشترك فيه كل نموذج في Poly AI Assistant.",
    bestForEn: ["Arabic and English tasks", "Chat and drafting in either language", "Everyday chat", "Pro-plan usage"],
    bestForAr: ["المهام بالعربية والإنجليزية", "المحادثة والصياغة بأي من اللغتين", "المحادثة اليومية", "الاستخدام ضمن خطة Pro"],
    highlightsEn: ["Strong Arabic support", "Broad language coverage", "Included from Pro"],
    highlightsAr: ["دعم عربي قوي", "تغطية لغوية واسعة", "متاح ابتداءً من خطة Pro"],
    pills: { en: ["MULTILINGUAL"], ar: ["متعدد اللغات"] },
  },
  {
    slug: "grok-4-5", id: "grok-4.5", name: "Grok 4.5", maker: "xAI",
    type: "chat", plan: "pro",
    taglineEn: "xAI's frontier Grok, tuned for reasoning.",
    taglineAr: "نموذج Grok المتقدّم من xAI، مضبوط للاستدلال.",
    introEn: "Grok 4.5 is xAI's frontier chat model, built for strong reasoning and a witty, direct voice with a large 256K-token context window. In Poly AI Assistant you can chat with Grok 4.5, switch to another model mid-conversation the moment a different one fits better, and ground it on your own documents inside a Project. It is included from the Pro plan and runs on the same shared credit pool as every other model.",
    introAr: "Grok 4.5 هو نموذج المحادثة المتقدّم من xAI، مصمَّم لاستدلال قوي وأسلوب مباشر بنافذة سياق كبيرة تصل إلى 256 ألف توكن. في Poly AI Assistant يمكنك التحدّث مع Grok 4.5، والتبديل إلى نموذج آخر في منتصف المحادثة عندما يناسبك نموذج مختلف، وبناؤه على مستنداتك داخل Project. وهو متاح ابتداءً من خطة Pro ويعمل على رصيد الـ credits المشترك نفسه مثل أي نموذج آخر.",
    bestForEn: ["Frontier reasoning", "Direct, witty answers", "Long-context work", "Everyday chat with depth"],
    bestForAr: ["استدلال متقدّم", "إجابات مباشرة وذكية", "العمل بسياق طويل", "محادثة يومية بعمق"],
    highlightsEn: ["Frontier-level reasoning", "Large 256K-token context", "Included from Pro"],
    highlightsAr: ["استدلال بمستوى متقدّم", "سياق كبير يصل إلى 256 ألف توكن", "متاح ابتداءً من خطة Pro"],
    pills: { en: ["FRONTIER", "REASONING"], ar: ["متقدّم", "استدلال"] },
  },
  // ── Image ──────────────────────────────────────────────────────────────
  {
    slug: "gemini-3-1-flash-lite-image", id: "gemini-3.1-flash-lite-image", name: "Nano Banana 2 Lite", maker: "Google",
    type: "image", plan: "free",
    taglineEn: "Google's free built-in image engine for everyone.",
    taglineAr: "محرّك صور Google المدمج والمجاني للجميع.",
    introEn: "Nano Banana 2 Lite is Google's fast, lightweight image engine and the one that powers image generation on the Poly AI Assistant Free plan. Describe what you want and create the image right inside the same workspace as your chat, then save it to your Gallery. It runs on the same shared credit pool as every other model, so trying it costs no extra setup.",
    introAr: "Nano Banana 2 Lite هو محرّك الصور السريع والخفيف من Google، وهو الذي يشغّل توليد الصور في خطة Poly AI Assistant المجانية. صِف ما تريده وأنشئ الصورة داخل مساحة العمل نفسها الخاصة بمحادثتك، ثم احفظها في معرضك. يعمل على رصيد الـ credits المشترك نفسه مثل أي نموذج آخر، فتجربته لا تتطلّب أي إعداد إضافي.",
    bestForEn: ["Trying image generation for free", "Quick social posts and thumbnails", "Fast everyday visuals", "Getting started with no card"],
    bestForAr: ["تجربة توليد الصور مجانًا", "منشورات ومصغّرات سريعة", "صور يومية سريعة", "البدء دون بطاقة ائتمان"],
    highlightsEn: ["Free for everyone, no credit card", "Fast, lightweight generation", "Saved to your Gallery"],
    highlightsAr: ["مجاني للجميع دون بطاقة", "توليد سريع وخفيف", "محفوظ في معرضك"],
    pills: { en: ["FAST"], ar: ["سريع"] },
  },
  {
    slug: "gemini-3-1-flash-image", id: "gemini-3.1-flash-image", name: "Nano Banana 2", maker: "Google",
    type: "image", plan: "max",
    taglineEn: "Google's sharper Nano Banana, from the Max plan.",
    taglineAr: "نسخة Nano Banana الأدقّ من Google، ابتداءً من خطة Max.",
    introEn: "Nano Banana 2 is Google's higher-quality image engine, a clear step up from the Lite version in detail and prompt accuracy. In Poly AI Assistant you can generate in square, portrait and landscape ratios and reuse results straight from your Gallery. It is included from the Max plan and shares the same credit pool as every other model.",
    introAr: "Nano Banana 2 هو محرّك الصور الأعلى جودة من Google، وخطوة واضحة للأمام عن نسخة Lite في التفاصيل ودقّة اتّباع الوصف. في Poly AI Assistant يمكنك التوليد بنِسَب مربّعة وطولية وعرضية وإعادة استخدام النتائج مباشرة من معرضك. وهو متاح ابتداءً من خطة Max ويشارك رصيد الـ credits المشترك نفسه مثل أي نموذج آخر.",
    bestForEn: ["Detailed, accurate images", "Marketing and product visuals", "Social posts and banners", "Concepts and mood boards"],
    bestForAr: ["صور دقيقة ومفصّلة", "صور التسويق والمنتجات", "منشورات ولافتات السوشيال", "التصوّرات ولوحات الإلهام"],
    highlightsEn: ["Sharper detail than Lite", "Strong prompt accuracy", "Included from Max"],
    highlightsAr: ["تفاصيل أدقّ من Lite", "دقّة عالية في اتّباع الوصف", "متاح ابتداءً من خطة Max"],
    pills: { en: ["FAST", "EDIT"], ar: ["سريع", "تعديل"] },
  },
  {
    slug: "qwen-image-2-0-pro", id: "qwen-image-2.0-pro", name: "Qwen Image 2.0 Pro", maker: "Alibaba",
    type: "image", plan: "max",
    taglineEn: "Alibaba's pro image engine with strong text rendering.",
    taglineAr: "محرّك الصور الاحترافي من Alibaba بعرض نصّي قوي.",
    introEn: "Qwen Image 2.0 Pro is Alibaba's professional image engine, known for crisp detail and unusually reliable text-in-image rendering. In Poly AI Assistant you can use it for posters, product shots and layouts where the words have to come out clean, all inside the same workspace as your chat. It is included from the Max plan and runs on the shared credit pool.",
    introAr: "Qwen Image 2.0 Pro هو محرّك الصور الاحترافي من Alibaba، معروف بوضوح التفاصيل ودقّته غير المعتادة في عرض النصوص داخل الصورة. في Poly AI Assistant يمكنك استخدامه للملصقات وصور المنتجات والتصميمات التي يجب أن تظهر فيها الكلمات نظيفة، كل ذلك داخل مساحة العمل نفسها الخاصة بمحادثتك. وهو متاح ابتداءً من خطة Max ويعمل على رصيد الـ credits المشترك.",
    bestForEn: ["Posters and text-in-image", "Product and marketing shots", "Arabic and English layouts", "Detailed illustrations"],
    bestForAr: ["الملصقات والنصوص داخل الصورة", "صور المنتجات والتسويق", "تصميمات بالعربية والإنجليزية", "الرسوم التفصيلية"],
    highlightsEn: ["Reliable text rendering", "Crisp, detailed output", "Included from Max"],
    highlightsAr: ["عرض نصّي موثوق", "مخرجات واضحة ومفصّلة", "متاح ابتداءً من خطة Max"],
    pills: { en: ["PHOTO", "DESIGN"], ar: ["صورة", "تصميم"] },
  },
  {
    // Sits alongside Qwen Image 2.0 Pro above, added, not a replacement.
    // Same Max tier (folded in from the old Plus tier).
    slug: "qwen-image-3-0-pro", id: "qwen-image-3.0-pro", name: "Qwen Image 3.0 Pro", maker: "Alibaba",
    type: "image", plan: "max",
    taglineEn: "Alibaba's newest pro image engine, sharper still.",
    taglineAr: "أحدث محرّك صور احترافي من Alibaba، بدقّة أعلى.",
    introEn: "Qwen Image 3.0 Pro is Alibaba's newest professional image engine, a step up from 2.0 Pro in detail and prompt accuracy while keeping the same unusually reliable text-in-image rendering. In Poly AI Assistant you can use it for posters, product shots and layouts where the words have to come out clean, all inside the same workspace as your chat. It is included from the Max plan and runs on the shared credit pool.",
    introAr: "Qwen Image 3.0 Pro هو أحدث محرّكات الصور الاحترافية من Alibaba، خطوة للأمام عن 2.0 Pro في التفاصيل ودقّة اتّباع الوصف، مع الحفاظ على دقّته غير المعتادة في عرض النصوص داخل الصورة. في Poly AI Assistant يمكنك استخدامه للملصقات وصور المنتجات والتصميمات التي يجب أن تظهر فيها الكلمات نظيفة، كل ذلك داخل مساحة العمل نفسها الخاصة بمحادثتك. وهو متاح ابتداءً من خطة Max ويعمل على رصيد الـ credits المشترك.",
    bestForEn: ["Posters and text-in-image", "Product and marketing shots", "Arabic and English layouts", "Detailed illustrations"],
    bestForAr: ["الملصقات والنصوص داخل الصورة", "صور المنتجات والتسويق", "تصميمات بالعربية والإنجليزية", "الرسوم التفصيلية"],
    highlightsEn: ["Sharper detail than 2.0 Pro", "Reliable text rendering", "Included from Max"],
    highlightsAr: ["تفاصيل أدقّ من 2.0 Pro", "عرض نصّي موثوق", "متاح ابتداءً من خطة Max"],
    pills: { en: ["PHOTO", "DESIGN"], ar: ["صورة", "تصميم"] },
  },
  {
    slug: "wan2-7-image-pro", id: "wan2.7-image-pro", name: "Wan 2.7 Image Pro", maker: "Alibaba",
    type: "image", plan: "max",
    taglineEn: "Alibaba's newest Wan image engine, pro quality.",
    taglineAr: "أحدث محرّكات صور Wan من Alibaba بجودة احترافية.",
    introEn: "Wan 2.7 Image Pro is the newest and highest-quality engine in Alibaba's Wan image family, tuned for photorealism and rich lighting. In Poly AI Assistant you can generate in every ratio for posts, thumbnails and banners, then save and reuse from your Gallery. It is included from the Max plan and shares the same credit pool as every other model.",
    introAr: "Wan 2.7 Image Pro هو أحدث وأعلى محرّكات عائلة Wan للصور جودةً من Alibaba، مضبوط للواقعية الفوتوغرافية والإضاءة الغنية. في Poly AI Assistant يمكنك التوليد بكل النِسَب للمنشورات والمصغّرات واللافتات، ثم الحفظ وإعادة الاستخدام من معرضك. وهو متاح ابتداءً من خطة Max ويشارك رصيد الـ credits المشترك نفسه مثل أي نموذج آخر.",
    bestForEn: ["Photorealistic images", "Marketing and product visuals", "Rich lighting and scenes", "Social posts and banners"],
    bestForAr: ["صور واقعية فوتوغرافية", "صور التسويق والمنتجات", "إضاءة ومشاهد غنية", "منشورات ولافتات السوشيال"],
    highlightsEn: ["Newest Wan image engine", "Strong photorealism", "Included from Max"],
    highlightsAr: ["أحدث محرّك صور Wan", "واقعية فوتوغرافية قوية", "متاح ابتداءً من خطة Max"],
    pills: { en: ["FAST"], ar: ["سريع"] },
  },
  {
    slug: "grok-imagine-image", id: "grok-imagine-image", name: "Grok Imagine", maker: "xAI",
    type: "image", plan: "max",
    taglineEn: "xAI's expressive image engine for bold ideas.",
    taglineAr: "محرّك الصور المعبّر من xAI للأفكار الجريئة.",
    introEn: "Grok Imagine is xAI's image engine, tuned for expressive, stylized and imaginative visuals from a plain text prompt. In Poly AI Assistant you can generate it in any ratio and save your favorites to the Gallery, all inside the same workspace as your chat. It is included from the Max plan and runs on the shared credit pool.",
    introAr: "Grok Imagine هو محرّك الصور من xAI، مضبوط للصور المعبّرة والأسلوبية والخيالية انطلاقًا من وصف نصّي بسيط. في Poly AI Assistant يمكنك توليده بأي نِسبة وحفظ المفضّلات في المعرض، كل ذلك داخل مساحة العمل نفسها الخاصة بمحادثتك. وهو متاح ابتداءً من خطة Max ويعمل على رصيد الـ credits المشترك.",
    bestForEn: ["Stylized, creative visuals", "Concept art and ideas", "Social and editorial images", "Bold, imaginative prompts"],
    bestForAr: ["صور أسلوبية وإبداعية", "فن المفاهيم والأفكار", "صور السوشيال والتحرير", "أوصاف جريئة وخيالية"],
    highlightsEn: ["Expressive, stylized output", "Any aspect ratio", "Included from Max"],
    highlightsAr: ["مخرجات معبّرة وأسلوبية", "أي نِسبة أبعاد", "متاح ابتداءً من خطة Max"],
    pills: { en: ["FAST"], ar: ["سريع"] },
  },
  {
    slug: "z-image-turbo", id: "z-image-turbo", name: "Z-Image Turbo", maker: "Alibaba",
    type: "image", plan: "max",
    taglineEn: "Alibaba's turbo engine for near-instant images.",
    taglineAr: "محرّك Alibaba التوربو لصور شبه فورية.",
    introEn: "Z-Image Turbo is Alibaba's speed-first image engine, built to return results in seconds so you can iterate rapidly on an idea. In Poly AI Assistant it is ideal for fast drafts, variations and high-volume batches, all on the same shared credit pool as every other model. It is included from the Max plan.",
    introAr: "Z-Image Turbo هو محرّك الصور الذي تأتي فيه السرعة أولًا من Alibaba، مصمَّم لإعادة النتائج في ثوانٍ لتكرّر فكرتك بسرعة. في Poly AI Assistant هو مثالي للمسوّدات السريعة والتنويعات والدفعات الكثيفة، كل ذلك على رصيد الـ credits المشترك نفسه مثل أي نموذج آخر. وهو متاح ابتداءً من خطة Max.",
    bestForEn: ["Near-instant generation", "Fast drafts and variations", "High-volume batches", "Rapid iteration"],
    bestForAr: ["توليد شبه فوري", "مسوّدات وتنويعات سريعة", "دفعات كثيفة", "تكرار سريع"],
    highlightsEn: ["Results in seconds", "Great for iteration", "Included from Max"],
    highlightsAr: ["نتائج في ثوانٍ", "ممتاز للتكرار", "متاح ابتداءً من خطة Max"],
    pills: { en: ["FAST"], ar: ["سريع"] },
  },
  {
    slug: "gpt-image-2", id: "gpt-image-2", name: "GPT Image 2", maker: "OpenAI",
    type: "image", plan: "max",
    taglineEn: "OpenAI's flagship image engine, from the Max plan.",
    taglineAr: "محرّك الصور الرائد من OpenAI، ابتداءً من خطة Max.",
    introEn: "GPT Image 2 is OpenAI's newest flagship image engine, strong at prompt following, realistic scenes and clean in-image text. In Poly AI Assistant you can generate in every ratio and reuse results straight from your Gallery, all inside the same workspace as your chat. It is included from the Max plan and shares the same credit pool as every other model.",
    introAr: "GPT Image 2 هو أحدث محرّكات الصور الرائدة من OpenAI، قوي في اتّباع الوصف والمشاهد الواقعية والنصوص النظيفة داخل الصورة. في Poly AI Assistant يمكنك التوليد بكل النِسَب وإعادة استخدام النتائج مباشرة من معرضك، كل ذلك داخل مساحة العمل نفسها الخاصة بمحادثتك. وهو متاح ابتداءً من خطة Max ويشارك رصيد الـ credits المشترك نفسه مثل أي نموذج آخر.",
    bestForEn: ["Accurate prompt following", "Realistic scenes and products", "Clean in-image text", "Marketing visuals"],
    bestForAr: ["اتّباع دقيق للوصف", "مشاهد ومنتجات واقعية", "نصوص نظيفة داخل الصورة", "صور التسويق"],
    highlightsEn: ["Flagship OpenAI quality", "Excellent prompt accuracy", "Included from Max"],
    highlightsAr: ["جودة OpenAI الرائدة", "دقّة ممتازة في اتّباع الوصف", "متاح ابتداءً من خطة Max"],
    pills: { en: ["PHOTOREAL", "EDIT"], ar: ["واقعي", "تعديل"] },
  },
  {
    slug: "gpt-image-1-5", id: "gpt-image-1.5", name: "GPT Image 1.5", maker: "OpenAI",
    type: "image", plan: "max",
    taglineEn: "OpenAI's fast, dependable image engine on Max.",
    taglineAr: "محرّك الصور السريع والموثوق من OpenAI ضمن Max.",
    introEn: "GPT Image 1.5 is OpenAI's fast, dependable image engine, a lighter companion to GPT Image 2 for everyday visuals at speed. In Poly AI Assistant you can switch between the two depending on how much quality a shot needs, all on the same shared credit pool. It is included from the Max plan.",
    introAr: "GPT Image 1.5 هو محرّك الصور السريع والموثوق من OpenAI، رفيق أخفّ لـ GPT Image 2 للصور اليومية بسرعة. في Poly AI Assistant يمكنك التبديل بينهما حسب مقدار الجودة التي تحتاجها اللقطة، كل ذلك على رصيد الـ credits المشترك نفسه. وهو متاح ابتداءً من خطة Max.",
    bestForEn: ["Fast everyday visuals", "Drafts and iterations", "Social and marketing content", "High-volume work"],
    bestForAr: ["صور يومية سريعة", "المسوّدات والتكرارات", "محتوى السوشيال والتسويق", "العمل الكثيف"],
    highlightsEn: ["Fast, dependable output", "Great speed-to-quality balance", "Included from Max"],
    highlightsAr: ["مخرجات سريعة وموثوقة", "توازن ممتاز بين السرعة والجودة", "متاح ابتداءً من خطة Max"],
    pills: { en: ["PHOTOREAL"], ar: ["واقعي"] },
  },
  {
    slug: "gemini-3-pro-image", id: "gemini-3-pro-image", name: "Nano Banana Pro", maker: "Google",
    type: "image", plan: "max",
    taglineEn: "Google's top-tier Nano Banana, from the Max plan.",
    taglineAr: "أرقى نسخ Nano Banana من Google، ابتداءً من خطة Max.",
    introEn: "Nano Banana Pro is the top tier of Google's Nano Banana image family, built for the highest detail, fidelity and prompt accuracy. In Poly AI Assistant you reach for it when a hero image or product shot has to be flawless, and generate in every ratio inside the same workspace as your chat. It is included from the Max plan and shares the credit pool with every other model.",
    introAr: "Nano Banana Pro هو أرقى مستويات عائلة Nano Banana للصور من Google، مصمَّم لأعلى قدر من التفاصيل والدقّة والالتزام بالوصف. في Poly AI Assistant تلجأ إليه عندما يجب أن تكون الصورة الرئيسية أو لقطة المنتج بلا عيوب، وتولّد بكل النِسَب داخل مساحة العمل نفسها الخاصة بمحادثتك. وهو متاح ابتداءً من خطة Max ويشارك رصيد الـ credits مع أي نموذج آخر.",
    bestForEn: ["Hero and product images", "Highest-fidelity output", "Detailed, precise scenes", "Premium marketing visuals"],
    bestForAr: ["الصور الرئيسية وصور المنتجات", "أعلى دقّة في المخرجات", "مشاهد دقيقة ومفصّلة", "صور تسويق راقية"],
    highlightsEn: ["Top-tier Nano Banana quality", "Highest detail and fidelity", "Included from Max"],
    highlightsAr: ["أرقى جودة Nano Banana", "أعلى تفاصيل ودقّة", "متاح ابتداءً من خطة Max"],
    pills: { en: ["PHOTOREAL", "PRO"], ar: ["واقعي", "برو"] },
  },
  {
    slug: "grok-imagine-image-quality", id: "grok-imagine-image-quality", name: "Grok Imagine Quality", maker: "xAI",
    type: "image", plan: "max",
    taglineEn: "xAI's high-fidelity Grok Imagine, from Max.",
    taglineAr: "نسخة Grok Imagine عالية الدقّة من xAI، ابتداءً من Max.",
    introEn: "Grok Imagine Quality is the high-fidelity tier of xAI's Grok Imagine, trading a little speed for richer detail and cleaner results. In Poly AI Assistant you use it when an expressive, stylized image also needs to hold up at full resolution, all on the same shared credit pool. It is included from the Max plan.",
    introAr: "Grok Imagine Quality هي النسخة عالية الدقّة من Grok Imagine من xAI، تتنازل عن قليل من السرعة مقابل تفاصيل أغنى ونتائج أنظف. في Poly AI Assistant تستخدمها عندما تحتاج الصورة المعبّرة والأسلوبية أن تصمد أيضًا بدقّة كاملة، كل ذلك على رصيد الـ credits المشترك نفسه. وهي متاحة ابتداءً من خطة Max.",
    bestForEn: ["High-resolution stylized art", "Concept and editorial images", "Detailed creative visuals", "Premium social content"],
    bestForAr: ["فن أسلوبي عالي الدقّة", "صور المفاهيم والتحرير", "صور إبداعية مفصّلة", "محتوى سوشيال راقٍ"],
    highlightsEn: ["Higher fidelity than base Grok Imagine", "Rich, detailed output", "Included from Max"],
    highlightsAr: ["دقّة أعلى من Grok Imagine الأساسي", "مخرجات غنية ومفصّلة", "متاح ابتداءً من خطة Max"],
    pills: { en: ["PHOTOREAL", "QUALITY"], ar: ["واقعي", "جودة"] },
  },
];

export function getModel(slug: string): ModelEntry | undefined {
  return MODELS.find((m) => m.slug === slug);
}

export function modelsByType(type: ModelType): ModelEntry[] {
  return MODELS.filter((m) => m.type === type);
}
