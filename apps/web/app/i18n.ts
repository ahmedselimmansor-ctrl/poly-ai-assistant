export type Locale = "en" | "ar";

export type FeatureMeta = {
  slug: string;
  label: string;
  emoji: string;
  // Swatch colour used in the sidebar dot + feature-page hero. Added two
  // values (teal, amber) with the move to 10 features.
  color: "cyan" | "purple" | "yellow" | "green" | "pink" | "orange" | "blue" | "red" | "teal" | "amber" | "indigo" | "rose" | "fuchsia";
  // text → composer shows the chat LLMs (Opus / GPT / Gemini / GLM / …).
  // image → composer shows the image model group instead. (A "video" modality
  // existed before video generation was removed product-wide; no feature uses
  // it anymore, so it was dropped from this union.)
  modality: "text" | "image";
  // Optional composer model allowlist (model ids). When set, the feature's
  // composer offers ONLY these models instead of the full modality group —
  // e.g. Presentation exposes a curated trio of image models.
  models?: ReadonlyArray<string>;
};

export type LocaleStrings = {
  dir: "ltr" | "rtl";
  new: string; newChat: string; recent: string; customize: string; connectors: string; connectorsDesc: string;
  greetAm: string; greetPm: string; greetEve: string; greetItalic: string;
  user: string; plan: string; status: string;
  placeholder: string; placeholderHint: string; disclaim: string;
  addConnector: string; addConnectorDesc: string; addFile: string;
  webSearch: string; webSearchDesc: string;
  deepResearch: string; deepResearchDesc: string;
  agentMode: string; agentModeDesc: string; agentWorking: string;
  fromTools: string; settings: string; settingsDesc: string; plans: string; plansDesc: string;
  logout: string; logoutDesc: string;
  appearance: string; language: string; themeLight: string; themeDark: string; themeSystem: string;
  langEN: string; langAR: string;
  // ── features (replaces spaces) ────────────────────────────────────────────
  featuresHeader: string;
  features: ReadonlyArray<FeatureMeta>;
  // ── Projects (Claude Projects / Perplexity Spaces analogue) ────────────────
  projectsHeader: string;
  newProject: string;
  createProject: string;
  projectNameLabel: string;
  projectNamePlaceholder: string;
  projectDescriptionLabel: string;
  projectDescriptionPlaceholder: string;
  chooseIcon: string;
  noProjectsYet: string;
  deleteProject: string;
  projectChatPlaceholder: string;
  allProjects: string;
  searchProjects: string;
  instructionsTellHint: string;
  filesHint: string;
  memoryPanel: string; memoryHint: string; addMemory: string;
  updatedAgo: string;
  noProjectsMatch: string;
  clearSearch: string;
  newThread: string;
  deleteProjectConfirm: string;
  projectNotFound: string;
  createFailed: string;
  send: string;
  stop: string;
  errorPrefix: string;
  quotaReached: string;
  instructions: string; instructionsDesc: string;
  filesFolders: string; filesFoldersDesc: string;
  connectorsPanel: string; connectorsPanelDesc: string;
  // ── chat extras ───────────────────────────────────────────────────────────
  modelHeader: string; modeHeader: string;
  modes: ReadonlyArray<{ id: string; label: string; color: string }>;
  // ── feature workspace strings ────────────────────────────────────────────
  workspace: string;
  signInToKeepHistory: string;
  noChatsYet: string;
  loadingChats: string;
  featureChatEmpty: string;
  featureChatEmptyVisual: string;
  imageGroup: string;
  generatingImage: string;
  mediaFailed: string;
  download: string;
  aspectRatio: string;
  negativePrompt: string;
  seed: string;
  batch: string;
  lockSeed: string;
  galleryTitle: string;
  galleryEmpty: string;
  galleryDeleteConfirm: string;
  galleryCreateCta: string;
  openInCanvas: string;
  canvasTitle: string;
  canvasPreview: string;
  canvasCode: string;
  downloadMd: string;
  downloadPdf: string;
  copy: string;
  close: string;
  // ── Common actions / dialogs (used by recent UI additions) ───────────────
  cancel: string;
  save: string;
  saving: string;
  saved: string; connected: string; copied: string;
  rename: string;
  renameChat: string;
  delete: string;
  edit: string;
  more: string;
  chatOptions: string;
  chatTitle: string;
  untitledChat: string;
  saveInstructions: string;
  remove: string;
  resizeSidebar: string;
  resizeSubSidebar: string;
  resizeRail: string;
  collapseSidebar: string;
  expandSidebar: string;
  collapseRail: string;
  expandRail: string;
  voiceStart: string;
  voiceListening: string;
  voiceUnsupported: string;
  toggleNavigation: string;
  featureSettings: string;
  // ── Auth pages ────────────────────────────────────────────────────────
  welcomeBack: string;
  signInToContinue: string;
  signInCta: string;
  signUpCta: string;
  signUpToContinue: string;
  createAccount: string;
  emailLabel: string;
  passwordLabel: string;
  mfaCodePrompt: string;
  authenticatorCode: string;
  mfaCodePlaceholder: string;
  verifyAndSignIn: string;
  forgotPassword: string;
  noAccountYet: string;
  createOne: string;
  alreadyHaveAccount: string;
  signInLink: string;
  // ── Misc UI bits ──────────────────────────────────────────────────────
  sources: string;
  closeDialog: string;
  searchConnectorsPlaceholder: string;
  allKinds: string;
  apiKind: string;
  scrapeKind: string;
  hybridKind: string;
  allFeaturesFilter: string;
  disconnect: string;
  generating: string;
  searchingWeb: string;
  workingOnIt: string;
  retry: string;
  sidebarLabel: string;
  settingsNavLabel: string;
  addLabel: string;
  micLabel: string;
  // Settings page (General + Usage tabs)
  settingsTitle: string;
  settingsSignedOut: string;
  settingsSignIn: string;
  settingsGeneral: string;
  settingsUsage: string;
  settingsProfile: string;
  settingsAvatar: string;
  settingsFullName: string;
  settingsFullNamePh: string;
  settingsCallYou: string;
  settingsCallYouPh: string;
  settingsWork: string;
  settingsWorkSelect: string;
  settingsWorkWriter: string;
  settingsWorkTranslator: string;
  settingsWorkBusiness: string;
  settingsWorkFinance: string;
  settingsWorkResearcher: string;
  settingsWorkEducator: string;
  settingsWorkStudent: string;
  settingsWorkDeveloper: string;
  settingsWorkOther: string;
  settingsEmail: string;
  settingsPlan: string;
  settingsAdminSuffix: string;
  settingsInstructionsHeader: string;
  settingsInstructionsHint: string;
  settingsInstructionsPh: string;
  settingsUsageHeader: string;
  settingsUsageIntro1: string;
  settingsUsageIntro2: string;
  settingsUsageLoading: string;
  settingsUsageEmpty: string;
  settingsCreditsHeader: string;
  settingsCreditsRemaining: string;
  settingsPlanHeader: string;
  settingsPlanIntro: string;
  settingsPlanSuffix: string;
  settingsManageSub: string;
};

// The sidebar feature categories — single source of truth. Slug is
// used in /features/<slug> URLs and as the persisted database id. Order
// here is the order rendered in the sidebar.
//
// Two MODALITIES exist:
//   - text:   composes against TEXT_MODELS (chat).
//   - image:  Image / Presentation compose against IMAGE_MODELS.
// `modality` is what apps/web/app/lib/models.ts maps from a slug to
// the right model list.
const FEATURES_EN: ReadonlyArray<FeatureMeta> = [
  { slug: "image",          label: "Image generation",                    emoji: "🖼️", color: "fuchsia", modality: "image"  },
  { slug: "cinema",         label: "Cinema Studio",                       emoji: "🎞️", color: "indigo", modality: "text"   },
  { slug: "presentation",   label: "Presentation",                        emoji: "📽️", color: "orange", modality: "image",
    models: ["gpt-image-2", "wan2.7-image-pro", "qwen-image-2.0-pro"] },
];

const FEATURES_AR: ReadonlyArray<FeatureMeta> = [
  { slug: "image",          label: "توليد الصور",                          emoji: "🖼️", color: "fuchsia", modality: "image"  },
  { slug: "cinema",         label: "استوديو السينما",                      emoji: "🎞️", color: "indigo", modality: "text"   },
  { slug: "presentation",   label: "العروض التقديمية",                     emoji: "📽️", color: "orange", modality: "image",
    models: ["gpt-image-2", "wan2.7-image-pro", "qwen-image-2.0-pro"] },
];

export const STR: Record<Locale, LocaleStrings> = {
  en: {
    dir: "ltr",
    new: "New",
    newChat: "New chat",
    recent: "History",
    customize: "Customize",
    connectors: "Connectors",
    connectorsDesc: "MCP servers · APIs · web sources",
    greetAm: "Good morning",
    greetPm: "Good afternoon",
    greetEve: "Good evening",
    greetItalic: "",
    user: "Ahmed Ramadan",
    plan: "Max plan",
    status: "Connectors online · streaming responses",
    placeholder: "Ask anything…",
    placeholderHint: "Pick a feature on the left for instructions, files and connectors tuned to that workflow.",
    disclaim: "Cited · zero retention · your data stays yours",
    addConnector: "Add connector",
    addConnectorDesc: "Pick from connected MCP servers",
    addFile: "Add file or folder",
    webSearch: "Web search",
    webSearchDesc: "Search the live web",
    deepResearch: "Deep research",
    deepResearchDesc: "Plan sub-questions, search many sources, write a cited report",
    agentMode: "Agent",
    agentModeDesc: "Plan and act across your connectors to complete a task",
    agentWorking: "Working…",
    fromTools: "From connected tools",
    settings: "Settings",
    settingsDesc: "Preferences · model defaults",
    plans: "Plans & billing",
    plansDesc: "Max plan · manage seats",
    logout: "Log out",
    logoutDesc: "End session",
    appearance: "Appearance",
    language: "Language",
    themeLight: "Light",
    themeDark: "Dark",
    themeSystem: "System",
    langEN: "English",
    langAR: "العربية",
    featuresHeader: "Features",
    features: FEATURES_EN,
    projectsHeader: "Projects",
    newProject: "New project",
    createProject: "Create project",
    projectNameLabel: "Project name",
    projectNamePlaceholder: "e.g. Research, Client X, Thesis",
    projectDescriptionLabel: "Description (optional)",
    projectDescriptionPlaceholder: "What is this project for?",
    chooseIcon: "Choose an icon",
    noProjectsYet: "No projects yet",
    deleteProject: "Delete project",
    projectChatPlaceholder: "Ask anything in this project…",
    allProjects: "All projects",
    searchProjects: "Search projects…",
    instructionsTellHint: "Tell the assistant how it should work in this project.",
    filesHint: "Add reference docs the assistant should use as context.",
    memoryPanel: "Memory",
    memoryHint: "Facts the assistant remembers in every chat in this project.",
    addMemory: "Add memory",
    updatedAgo: "Updated",
    noProjectsMatch: "No projects match your search",
    clearSearch: "Clear search",
    newThread: "New thread",
    deleteProjectConfirm: "Delete this project and all its threads, files and instructions? This can't be undone.",
    projectNotFound: "Project not found",
    createFailed: "Couldn't create the project. Please try again.",
    send: "Send",
    stop: "Stop",
    errorPrefix: "Error: ",
    quotaReached: "You've reached your plan's monthly usage limit. Upgrade for more.",
    instructions: "Instructions",
    instructionsDesc: "Custom system prompt that runs on every chat in this feature.",
    filesFolders: "Files & folders",
    filesFoldersDesc: "PDFs, documents, or notes for grounding answers in this feature.",
    connectorsPanel: "Connectors",
    connectorsPanelDesc: "MCP servers Poly AI Assistant may call for this feature.",
    modelHeader: "Reasoning engine",
    modeHeader: "Mode",
    modes: [
      { id: "bedside", label: "Fast",            color: "cyan"   },
      { id: "deep",    label: "Deep reasoning",  color: "purple" },
      { id: "cited",   label: "Cite mode",       color: "yellow" },
    ],
    workspace: "Workspace",
    signInToKeepHistory: "Sign in to keep history.",
    noChatsYet: "No chats yet",
    loadingChats: "Loading…",
    featureChatEmpty: "Start a new chat in this feature. Its instructions, files and connectors are applied automatically.",
    featureChatEmptyVisual: "Start a new chat in this feature. Its instructions and files are applied automatically.",
    imageGroup: "Image",
    generatingImage: "Generating image…",
    mediaFailed: "Generation failed. Please try again.",
    download: "Download",
    aspectRatio: "Aspect ratio",
    negativePrompt: "Negative prompt (what to avoid)",
    seed: "Seed",
    batch: "Count",
    lockSeed: "Lock seed for reproducible results",
    galleryTitle: "Library",
    galleryEmpty: "No generated media yet. Create your first image.",
    galleryDeleteConfirm: "Delete this asset? This can't be undone.",
    galleryCreateCta: "Create an image",
    openInCanvas: "Open in Canvas",
    canvasTitle: "Canvas",
    canvasPreview: "Preview",
    canvasCode: "Code",
    downloadMd: "Download Markdown",
    downloadPdf: "Download PDF",
    copy: "Copy",
    close: "Close",
    cancel: "Cancel",
    save: "Save",
    saving: "Saving…",
    saved: "Saved", connected: "Connected", copied: "Copied",
    rename: "Rename",
    renameChat: "Rename chat",
    delete: "Delete",
    edit: "Edit",
    more: "More",
    chatOptions: "Chat options",
    chatTitle: "Chat title",
    untitledChat: "Untitled chat",
    saveInstructions: "Save instructions",
    remove: "Remove",
    resizeSidebar: "Resize sidebar",
    resizeSubSidebar: "Resize sub-sidebar",
    resizeRail: "Resize rail",
    collapseSidebar: "Collapse sidebar",
    expandSidebar: "Expand sidebar",
    collapseRail: "Collapse rail",
    expandRail: "Expand rail",
    voiceStart: "Speak to type",
    voiceListening: "Listening… tap to stop",
    voiceUnsupported: "Voice input isn't supported in this browser. Try Chrome.",
    toggleNavigation: "Toggle navigation",
    featureSettings: "Feature settings",
    welcomeBack: "Welcome back",
    signInToContinue: "Sign in to continue with Poly AI Assistant.",
    signInCta: "Sign in",
    signUpCta: "Sign up",
    signUpToContinue: "Create an account to get started with Poly AI Assistant.",
    createAccount: "Create account",
    emailLabel: "Email",
    passwordLabel: "Password",
    mfaCodePrompt: "Enter the 6-digit code from your authenticator app, or a backup code.",
    authenticatorCode: "Authenticator code",
    mfaCodePlaceholder: "123456 or XXXX-XXXX",
    verifyAndSignIn: "Verify and sign in",
    forgotPassword: "Forgot password?",
    noAccountYet: "No account yet?",
    createOne: "Create one",
    alreadyHaveAccount: "Already have one?",
    signInLink: "Sign in",
    sources: "Sources",
    closeDialog: "Close dialog",
    searchConnectorsPlaceholder: "Search by id, name, or URL…",
    allKinds: "All kinds",
    apiKind: "API",
    scrapeKind: "Scrape",
    hybridKind: "Hybrid",
    allFeaturesFilter: "All features",
    disconnect: "Disconnect",
    generating: "Generating",
    searchingWeb: "Searching the web…",
    workingOnIt: "Working on it…",
    retry: "Retry",
    sidebarLabel: "Sidebar",
    settingsNavLabel: "Settings navigation",
    addLabel: "Add",
    micLabel: "Mic",
    settingsTitle: "Settings",
    settingsSignedOut: "You need to be signed in to view your settings.",
    settingsSignIn: "Sign in →",
    settingsGeneral: "General",
    settingsUsage: "Usage",
    settingsProfile: "Profile",
    settingsAvatar: "Avatar",
    settingsFullName: "Full name",
    settingsFullNamePh: "Your name",
    settingsCallYou: "What should the assistant call you?",
    settingsCallYouPh: "e.g. Dr. Ramadan",
    settingsWork: "What best describes your work?",
    settingsWorkSelect: "Select…",
    settingsWorkWriter: "Writer / Content creator",
    settingsWorkTranslator: "Translator / Linguist",
    settingsWorkBusiness: "Business / Operations",
    settingsWorkFinance: "Financial",
    settingsWorkResearcher: "Researcher / Scientist",
    settingsWorkEducator: "Educator",
    settingsWorkStudent: "Student",
    settingsWorkDeveloper: "Developer",
    settingsWorkOther: "Other",
    settingsEmail: "Email",
    settingsPlan: "Plan",
    settingsAdminSuffix: " · admin",
    settingsInstructionsHeader: "Instructions for the assistant",
    settingsInstructionsHint:
      "The assistant keeps these in mind across every chat. Useful for tone, domain focus, preferred output format, citation style, or boilerplate disclaimers you always want appended. Per-feature instructions on /features/* override these for that workflow.",
    settingsInstructionsPh:
      "e.g. I'm a B2B SaaS founder writing for engineers. Prefer concise answers, code samples in TypeScript, and cite primary docs over blog posts.",
    settingsUsageHeader: "Usage: last 30 days",
    settingsUsageIntro1:
      "How many answers each model produced. This is a count of replies, not of credits — different operations cost different amounts. Your active model is ",
    settingsUsageIntro2: ".",
    settingsUsageLoading: "Loading usage…",
    settingsUsageEmpty: "No chat activity in the last 30 days yet.",
    settingsCreditsHeader: "Credits this month",
    settingsCreditsRemaining: "remaining",
    settingsPlanHeader: "Plan",
    settingsPlanIntro: "You're on the ",
    settingsPlanSuffix: " plan.",
    settingsManageSub: "Manage subscription →",
  },
  ar: {
    dir: "rtl",
    new: "جديد",
    newChat: "محادثة جديدة",
    recent: "السجلّ",
    customize: "تخصيص",
    connectors: "الموصّلات",
    connectorsDesc: "خوادم MCP · APIs · مصادر ويب",
    greetAm: "صباح الخير",
    greetPm: "مساء الخير",
    greetEve: "مساء الخير",
    greetItalic: "",
    user: "أحمد رمضان",
    plan: "خطة Max",
    status: "الموصّلات متّصلة · ردود متدفّقة",
    placeholder: "اسأل أى سؤال…",
    placeholderHint: "اختر ميزة من اليمين لتعليمات وملفات وموصّلات خاصة بها.",
    disclaim: "موثّق · بدون احتفاظ بالبيانات · بياناتك ملكك",
    addConnector: "إضافة موصِّل",
    addConnectorDesc: "من خوادم MCP المتّصلة",
    addFile: "إضافة ملف أو مجلد",
    webSearch: "بحث في الويب",
    webSearchDesc: "ابحث في الويب مباشرةً",
    deepResearch: "بحث متعمّق",
    deepResearchDesc: "يخطّط أسئلة فرعية، يبحث في مصادر كثيرة، ويكتب تقريرًا موثّقًا",
    agentMode: "وكيل",
    agentModeDesc: "يخطّط وينفّذ عبر الموصّلات لإنجاز المهمة",
    agentWorking: "جارٍ العمل…",
    fromTools: "من الأدوات المتّصلة",
    settings: "الإعدادات",
    settingsDesc: "تفضيلات · إعدادات النموذج",
    plans: "الخطط والفوترة",
    plansDesc: "خطة Max · إدارة المقاعد",
    logout: "تسجيل الخروج",
    logoutDesc: "إنهاء الجلسة",
    appearance: "المظهر",
    language: "اللغة",
    themeLight: "فاتح",
    themeDark: "داكن",
    themeSystem: "تبعًا للنظام",
    langEN: "English",
    langAR: "العربية",
    featuresHeader: "الميزات",
    features: FEATURES_AR,
    projectsHeader: "المشاريع",
    newProject: "مشروع جديد",
    createProject: "إنشاء مشروع",
    projectNameLabel: "اسم المشروع",
    projectNamePlaceholder: "مثال: بحث، عميل X، الرسالة",
    projectDescriptionLabel: "الوصف (اختياري)",
    projectDescriptionPlaceholder: "ما الغرض من هذا المشروع؟",
    chooseIcon: "اختر أيقونة",
    noProjectsYet: "لا توجد مشاريع بعد",
    deleteProject: "حذف المشروع",
    projectChatPlaceholder: "اسأل أي شيء في هذا المشروع…",
    allProjects: "كل المشاريع",
    searchProjects: "ابحث في المشاريع…",
    instructionsTellHint: "أخبر المساعد كيف يعمل في هذا المشروع.",
    filesHint: "أضف مستندات مرجعية يستخدمها المساعد كسياق.",
    memoryPanel: "الذاكرة",
    memoryHint: "حقائق يتذكّرها المساعد في كل محادثة بهذا المشروع.",
    addMemory: "أضف معلومة",
    updatedAgo: "آخر تحديث",
    noProjectsMatch: "لا توجد مشاريع مطابقة لبحثك",
    clearSearch: "مسح البحث",
    newThread: "محادثة جديدة",
    deleteProjectConfirm: "حذف هذا المشروع وكل محادثاته وملفاته وتعليماته؟ لا يمكن التراجع.",
    projectNotFound: "المشروع غير موجود",
    createFailed: "تعذّر إنشاء المشروع. حاول مرة أخرى.",
    send: "إرسال",
    stop: "إيقاف",
    errorPrefix: "خطأ: ",
    quotaReached: "وصلت إلى حد الاستخدام الشهري لباقتك. رقِّ باقتك للمزيد.",
    instructions: "التعليمات",
    instructionsDesc: "نص توجيه يُطبَّق على كل محادثة فى هذه الميزة.",
    filesFolders: "الملفات والمجلدات",
    filesFoldersDesc: "ملفات PDF أو مستندات أو ملاحظات تستند إليها الإجابات.",
    connectorsPanel: "الموصّلات",
    connectorsPanelDesc: "خوادم MCP التى يستدعيها Poly AI Assistant لهذه الميزة.",
    modelHeader: "محرّك الاستدلال",
    modeHeader: "الوضع",
    modes: [
      { id: "bedside", label: "سريع",              color: "cyan"   },
      { id: "deep",    label: "استدلال عميق",       color: "purple" },
      { id: "cited",   label: "وضع الاستشهاد",      color: "yellow" },
    ],
    workspace: "مساحة عمل",
    signInToKeepHistory: "سجّل الدخول لحفظ السجل.",
    noChatsYet: "لا توجد محادثات بعد",
    loadingChats: "جارٍ التحميل…",
    featureChatEmpty: "ابدأ محادثة جديدة فى هذه الميزة. التعليمات والملفات والموصّلات الخاصة بها ستُستخدم تلقائيًا.",
    featureChatEmptyVisual: "ابدأ محادثة جديدة فى هذه الميزة. التعليمات والملفات الخاصة بها ستُستخدم تلقائيًا.",
    imageGroup: "صور",
    generatingImage: "جارٍ توليد الصورة…",
    mediaFailed: "فشل التوليد. حاول مرة أخرى.",
    download: "تنزيل",
    aspectRatio: "نسبة الأبعاد",
    negativePrompt: "وصف سلبي (ما يجب تجنّبه)",
    seed: "البذرة",
    batch: "العدد",
    lockSeed: "تثبيت البذرة لنتائج قابلة للتكرار",
    galleryTitle: "المكتبة",
    galleryEmpty: "لا توجد وسائط مُنشأة بعد. أنشئ أول صورة.",
    galleryDeleteConfirm: "حذف هذا العنصر؟ لا يمكن التراجع.",
    galleryCreateCta: "أنشئ صورة",
    openInCanvas: "افتح في الكانفس",
    canvasTitle: "الكانفس",
    canvasPreview: "معاينة",
    canvasCode: "الكود",
    downloadMd: "تنزيل Markdown",
    downloadPdf: "تنزيل PDF",
    copy: "نسخ",
    close: "إغلاق",
    cancel: "إلغاء",
    save: "حفظ",
    saving: "جارٍ الحفظ…",
    saved: "تم الحفظ", connected: "تم الاتصال", copied: "تم النسخ",
    rename: "إعادة تسمية",
    renameChat: "إعادة تسمية المحادثة",
    delete: "حذف",
    edit: "تعديل",
    more: "المزيد",
    chatOptions: "خيارات المحادثة",
    chatTitle: "عنوان المحادثة",
    untitledChat: "محادثة بلا عنوان",
    saveInstructions: "حفظ التعليمات",
    remove: "إزالة",
    resizeSidebar: "تغيير حجم الشريط الجانبى",
    resizeSubSidebar: "تغيير حجم الشريط الفرعى",
    resizeRail: "تغيير حجم الشريط",
    collapseSidebar: "طى الشريط الجانبى",
    expandSidebar: "توسعة الشريط الجانبى",
    collapseRail: "طى الشريط",
    expandRail: "توسعة الشريط",
    voiceStart: "اتكلم عشان تكتب",
    voiceListening: "بسمعك… دوس عشان توقف",
    voiceUnsupported: "الإدخال الصوتي مش مدعوم في المتصفح ده. جرّب Chrome.",
    toggleNavigation: "إظهار/إخفاء التنقّل",
    featureSettings: "إعدادات الميزة",
    welcomeBack: "أهلاً بعودتك",
    signInToContinue: "سجّل الدخول للمتابعة مع Poly AI Assistant.",
    signInCta: "تسجيل الدخول",
    signUpCta: "إنشاء حساب",
    signUpToContinue: "أنشئ حسابًا للبدء مع Poly AI Assistant.",
    createAccount: "إنشاء حساب",
    emailLabel: "البريد الإلكترونى",
    passwordLabel: "كلمة المرور",
    mfaCodePrompt: "أدخل الرمز المكوّن من 6 أرقام من تطبيق المصادقة، أو رمز احتياطى.",
    authenticatorCode: "رمز المصادقة",
    mfaCodePlaceholder: "123456 أو XXXX-XXXX",
    verifyAndSignIn: "تحقّق وسجّل الدخول",
    forgotPassword: "نسيت كلمة المرور؟",
    noAccountYet: "ليس لديك حساب؟",
    createOne: "أنشئ واحدًا",
    alreadyHaveAccount: "لديك حساب بالفعل؟",
    signInLink: "تسجيل الدخول",
    sources: "المصادر",
    closeDialog: "إغلاق الحوار",
    searchConnectorsPlaceholder: "ابحث بالمعرّف أو الاسم أو الرابط…",
    allKinds: "كل الأنواع",
    apiKind: "API",
    scrapeKind: "Scrape",
    hybridKind: "Hybrid",
    allFeaturesFilter: "كل الميزات",
    disconnect: "قطع الاتصال",
    generating: "جارٍ التوليد",
    searchingWeb: "جارٍ البحث في الويب…",
    workingOnIt: "بشتغل على طلبك…",
    retry: "إعادة المحاولة",
    sidebarLabel: "الشريط الجانبي",
    settingsNavLabel: "تنقل الإعدادات",
    addLabel: "إضافة",
    micLabel: "ميكروفون",
    settingsTitle: "الإعدادات",
    settingsSignedOut: "يجب تسجيل الدخول لعرض إعداداتك.",
    settingsSignIn: "تسجيل الدخول ←",
    settingsGeneral: "عام",
    settingsUsage: "الاستخدام",
    settingsProfile: "الملف الشخصي",
    settingsAvatar: "الصورة الرمزية",
    settingsFullName: "الاسم الكامل",
    settingsFullNamePh: "اسمك",
    settingsCallYou: "بماذا ترغب أن يناديك المساعد؟",
    settingsCallYouPh: "مثال: د. رمضان",
    settingsWork: "ما الذي يصف عملك على نحو أفضل؟",
    settingsWorkSelect: "اختر…",
    settingsWorkWriter: "كاتب / صانع محتوى",
    settingsWorkTranslator: "مترجم / لغوي",
    settingsWorkBusiness: "أعمال / عمليات",
    settingsWorkFinance: "مالية",
    settingsWorkResearcher: "باحث / عالم",
    settingsWorkEducator: "معلّم",
    settingsWorkStudent: "طالب",
    settingsWorkDeveloper: "مطوّر",
    settingsWorkOther: "أخرى",
    settingsEmail: "البريد الإلكتروني",
    settingsPlan: "الباقة",
    settingsAdminSuffix: " · مسؤول",
    settingsInstructionsHeader: "تعليمات للمساعد",
    settingsInstructionsHint:
      "يأخذ المساعد هذه التعليمات في الاعتبار في كل محادثة. مفيدة لتحديد النبرة، أو مجال التركيز، أو صيغة المخرجات المفضّلة، أو أسلوب الاستشهاد، أو إخلاءات المسؤولية الجاهزة التي ترغب في إضافتها دائمًا. تعليمات كل ميزة على /features/* تتجاوز هذه التعليمات في ذلك المسار.",
    settingsInstructionsPh:
      "مثال: أنا مؤسس شركة برمجيات B2B أكتب للمهندسين. أفضّل الإجابات المختصرة، وأمثلة الأكواد بلغة TypeScript، والاستشهاد بالوثائق الأساسية بدلًا من المدونات.",
    settingsUsageHeader: "الاستخدام: آخر 30 يومًا",
    settingsUsageIntro1:
      "عدد الإجابات التي أنتجها كل نموذج. هذا عدد ردود لا عدد أرصدة — فالعمليات المختلفة تكلّف أرصدة مختلفة. نموذجك النشط هو ",
    settingsUsageIntro2: ".",
    settingsUsageLoading: "جارٍ تحميل الاستخدام…",
    settingsUsageEmpty: "لا يوجد نشاط محادثة في آخر 30 يومًا حتى الآن.",
    settingsCreditsHeader: "الأرصدة هذا الشهر",
    settingsCreditsRemaining: "متبقٍ",
    settingsPlanHeader: "الباقة",
    settingsPlanIntro: "أنت على باقة ",
    settingsPlanSuffix: ".",
    settingsManageSub: "إدارة الاشتراك ←",
  },
};

// `brand` drives which SVG mark the model picker renders next to each row —
// Backwards-compat export. The full per-modality registry now lives in
// apps/web/app/lib/models.ts (TEXT_MODELS / IMAGE_MODELS / VIDEO_MODELS).
// Callers that need to know which models to render should use
// modelsForFeature(feature) from that module instead. This re-export
// stays so the settings/page.tsx "default model" picker and any other
// consumer of a flat list keeps compiling. Visual-only models are not
// included here because they're not picked from the text composer.
export { TEXT_MODELS as MODELS } from "./lib/models";
