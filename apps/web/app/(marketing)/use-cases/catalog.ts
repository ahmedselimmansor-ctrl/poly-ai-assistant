// Catalog for the per-use-case landing pages (/use-cases/[slug] + AR).
//
// Each entry is an audience/vertical Poly AI Assistant serves. Drives a templated,
// crawlable landing page that targets "AI for <use case>" searches and funnels
// into the product. Copy is carried in English and Arabic so it powers the /ar
// variant too.

export type UseCaseEntry = {
  slug: string;
  nameEn: string;
  nameAr: string;
  // Fused dative form ("لـ" + noun joined, e.g. "لفرق التسويق") for headlines
  // like "Poly AI Assistant لفرق التسويق". A detached "لـ" before an Arabic noun is
  // orthographically wrong, so pages must use this instead of `لـ ${nameAr}`.
  nameArFor: string;
  taglineEn: string;
  taglineAr: string;
  introEn: string;
  introAr: string;
  jobsEn: string[];   // concrete things this audience does in Poly AI Assistant
  jobsAr: string[];
  featuresEn: string[]; // Poly AI Assistant capabilities that matter most here
  featuresAr: string[];
};

export const USE_CASES: UseCaseEntry[] = [
  {
    slug: "marketing",
    nameEn: "Marketing teams", nameAr: "فرق التسويق", nameArFor: "لفرق التسويق",
    taglineEn: "Campaigns, copy and creative in one workspace.",
    taglineAr: "حملات ونصوص وتصاميم في مساحة عمل واحدة.",
    introEn: "Plan campaigns, write copy and generate on-brand visuals without juggling five tools. Poly AI Assistant puts 10 leading text models, image generation, and presentations in one workspace, in English and Arabic, so marketing work moves from idea to asset in one place.",
    introAr: "خطّط الحملات واكتب النصوص وولّد تصاميم متوافقة مع هويتك دون أن تتنقّل بين خمس أدوات. يضع Poly AI Assistant 10 نماذج نصيًا رائدًا وتوليد الصور والعروض التقديمية في مساحة عمل واحدة بالعربية والإنجليزية، فينتقل عمل التسويق من الفكرة إلى الأصل في مكان واحد.",
    jobsEn: ["Write ad copy, emails and landing pages", "Generate on-brand images for every campaign", "Brainstorm campaign angles with multiple models", "Repurpose one piece into many channels"],
    jobsAr: ["كتابة نصوص الإعلانات والإيميلات وصفحات الهبوط", "توليد صور إعلانية متوافقة مع الهوية", "العصف الذهني لزوايا الحملات بأكثر من نموذج", "إعادة استخدام محتوى واحد في قنوات كثيرة"],
    featuresEn: ["Multi-model chat", "Image generation", "Projects for each campaign", "Slides & presentations"],
    featuresAr: ["محادثة متعددة النماذج", "توليد الصور", "Projects لكل حملة", "العروض التقديمية Slides"],
  },
  {
    slug: "social-media",
    nameEn: "Social media creators", nameAr: "صنّاع محتوى السوشيال", nameArFor: "لصنّاع محتوى السوشيال",
    taglineEn: "Post ideas, captions and visuals, fast.",
    taglineAr: "أفكار بوستات وكابشنز وتصاميم، بسرعة.",
    introEn: "Keep your feed full without burning out. Generate post ideas, captions and hashtags, then create matching images in every aspect ratio, all in one workspace built for English and Arabic audiences.",
    introAr: "اجعل فيدك مليئًا دون أن تُنهك نفسك. ولّد أفكار بوستات وكابشنز وهاشتاجات، ثم أنشئ صورًا مناسبة بكل النِّسب، كلها في مساحة عمل واحدة مبنية للجمهور العربي والإنجليزي.",
    jobsEn: ["Generate captions and hashtags in EN or AR", "Create images in every aspect ratio, including vertical", "Plan a week of content in minutes", "Adapt one idea for every platform"],
    jobsAr: ["توليد كابشنز وهاشتاجات بالعربية أو الإنجليزية", "إنشاء صور بكل النِّسب، بما فيها العمودية", "تخطيط أسبوع محتوى في دقائق", "تكييف فكرة واحدة لكل منصة"],
    featuresEn: ["Image generation", "Captions in English and Arabic", "Projects for each channel", "Multi-model chat"],
    featuresAr: ["توليد الصور", "كابشنز بالعربية والإنجليزية", "Projects لكل قناة", "محادثة متعددة النماذج"],
  },
  {
    slug: "education",
    nameEn: "Teachers & education", nameAr: "المعلّمون والتعليم", nameArFor: "للمعلّمين والتعليم",
    taglineEn: "Lessons, materials and explanations in any language.",
    taglineAr: "دروس ومواد وشروحات بأي لغة.",
    introEn: "Build lesson plans, worksheets and clear explanations in seconds, in Arabic or English. Pin a model and your curriculum in a Project so the assistant stays grounded in how you teach.",
    introAr: "ابنِ خطط دروس وأوراق عمل وشروحات واضحة في ثوانٍ، بالعربية أو الإنجليزية. ثبّت نموذج ومنهجك في Project كي يظلّ المساعد ملتزمًا بطريقة تدريسك.",
    jobsEn: ["Create lesson plans and worksheets", "Explain hard topics simply", "Generate quizzes and examples", "Work in Arabic or English"],
    jobsAr: ["إنشاء خطط دروس وأوراق عمل", "شرح المواضيع الصعبة ببساطة", "توليد اختبارات وأمثلة", "العمل بالعربية أو الإنجليزية"],
    featuresEn: ["Projects with your curriculum", "Explanations in Arabic or English", "Multi-model chat", "Image generation for materials"],
    featuresAr: ["Projects بمنهجك", "شروحات بالعربية والإنجليزية", "محادثة متعددة النماذج", "توليد صور للمواد"],
  },
  {
    slug: "students",
    nameEn: "Students & researchers", nameAr: "الطلاب والباحثون", nameArFor: "للطلاب والباحثين",
    taglineEn: "Study, research and write with cited answers.",
    taglineAr: "ذاكر وابحث واكتب بإجابات موثّقة.",
    introEn: "Understand tough material, summarize sources and draft papers with the best models, in Arabic or English. Turn on Deep reasoning and Cite mode with live web search, so answers come back with sources you can check.",
    introAr: "افهم المواد الصعبة، لخّص المصادر، واكتب أبحاثك بأفضل النماذج، بالعربية أو الإنجليزية. شغّل وضع التفكير العميق ووضع الاستشهاد مع البحث المباشر على الويب، فالإجابات تعود بمصادر يمكنك مراجعتها.",
    jobsEn: ["Summarize papers and notes", "Get step-by-step explanations", "Draft and edit essays", "Research with cited, web-backed answers"],
    jobsAr: ["تلخيص الأبحاث والملاحظات", "شرح خطوة بخطوة", "صياغة وتحرير المقالات", "البحث بإجابات موثّقة من الويب"],
    featuresEn: ["Cite mode + web search", "Deep reasoning", "Projects for each subject", "English and Arabic"],
    featuresAr: ["وضع الاستشهاد + بحث الويب", "تفكير عميق", "Projects لكل مادة", "بالعربية والإنجليزية"],
  },
  {
    slug: "writers",
    nameEn: "Writers & content", nameAr: "الكتّاب وصنّاع المحتوى", nameArFor: "للكتّاب وصنّاع المحتوى",
    taglineEn: "Draft, edit and polish across models.",
    taglineAr: "صياغة وتحرير وتنقيح عبر النماذج.",
    introEn: "Move from blank page to finished piece. Brainstorm with one model, draft with another, then refine the result, in Arabic or English. Keep each piece grounded in your voice with a Project that holds your files and memory.",
    introAr: "انتقل من الصفحة الفارغة إلى النص الجاهز. اعصف ذهنيًا بنموذج، اكتب بنموذج آخر، ثم نقّح النتيجة، بالعربية أو الإنجليزية. اجعل كل نص ملتزمًا بأسلوبك مع Project يحفظ ملفاتك وذاكرتك.",
    jobsEn: ["Brainstorm and outline", "Draft long-form content", "Edit and rewrite across models", "Match your tone with Projects"],
    jobsAr: ["العصف الذهني ووضع الخطوط العريضة", "كتابة محتوى طويل", "التحرير وإعادة الصياغة عبر النماذج", "مطابقة أسلوبك عبر Projects"],
    featuresEn: ["Multi-model chat", "Projects for your voice", "Custom instructions", "English and Arabic"],
    featuresAr: ["محادثة متعددة النماذج", "Projects لأسلوبك", "تعليمات مخصّصة", "بالعربية والإنجليزية"],
  },
  {
    slug: "developers",
    nameEn: "Developers", nameAr: "المطوّرون", nameArFor: "للمطوّرين",
    taglineEn: "Code, debug and reason with top coding models.",
    taglineAr: "اكتب كود وصحّح وفكّر بأفضل نماذج البرمجة.",
    introEn: "Write code, debug and reason about systems with strong models like Claude Opus 5 and Qwen 3.7 Plus, switching models per task without leaving the workspace. Keep each codebase grounded in a Project that holds your files and memory, with cited, web-backed answers when you need them.",
    introAr: "اكتب كودًا وصحّح الأخطاء وفكّر في الأنظمة بنماذج قوية مثل Claude Opus 5 و Qwen 3.7 Plus، وبدّل النماذج حسب المهمة دون أن تغادر مساحة العمل. اجعل كل كود ملتزمًا بـ Project يحفظ ملفاتك وذاكرتك، مع إجابات موثّقة من الويب عندما تحتاجها.",
    jobsEn: ["Write and refactor code", "Debug and explain errors", "Reason about systems with deep research", "Ground answers in your project files"],
    jobsAr: ["كتابة وإعادة هيكلة الكود", "تصحيح وشرح الأخطاء", "التفكير في الأنظمة بالبحث العميق", "تأسيس الإجابات على ملفات مشروعك"],
    featuresEn: ["Top coding models", "Deep research & cited answers", "Projects with files & memory", "10 text models in one place"],
    featuresAr: ["أفضل نماذج البرمجة", "بحث عميق وإجابات موثّقة", "Projects بالملفات والذاكرة", "10 نماذج نصيًا في مكان واحد"],
  },
];

export function getUseCase(slug: string): UseCaseEntry | undefined {
  return USE_CASES.find((u) => u.slug === slug);
}
