/**
 * Server-side access rules — port of firestore.rules.
 *
 * The Firestore model let the client SDK read directly, so rules lived in
 * firestore.rules. With Postgres every request flows through /api/data/*,
 * which checks this table before touching the store.
 *
 * Default is DENY — a collection absent from the table is admin-only.
 */

export type ReadLevel = "public" | "publishedOnly" | "auth" | "owner" | "admin";
export type WriteLevel = "admin" | "owner" | "self" | "public";

export interface AccessRule {
  read: ReadLevel;
  write: WriteLevel;
  /** Field(s) on the doc identifying the owner (read:'owner'/write:'owner'). Any match wins. */
  ownerField?: string | string[];
  /** For read:'publishedOnly' — the boolean field checked (default "isPublished"). */
  publicField?: string;
  /** Doc ids readable by any authenticated user even when read:'admin'. */
  readIds?: string[];
}

const ADMIN_ONLY: AccessRule = { read: "admin", write: "admin" };
const PUBLIC_READ: AccessRule = { read: "public", write: "admin" };
const PUBLISHED_ONLY: AccessRule = { read: "publishedOnly", write: "admin" };
const AUTH_READ: AccessRule = { read: "auth", write: "admin" };
const AUTH_RW: AccessRule = { read: "auth", write: "self" };
const PUBLIC_RW: AccessRule = { read: "public", write: "public" };
const OWNER_RW = (...ownerField: string[]): AccessRule => ({
  read: "owner",
  write: "owner",
  ownerField,
});
const OWNER_READ = (...ownerField: string[]): AccessRule => ({
  read: "owner",
  write: "admin",
  ownerField,
});
const AUTH_READ_OWNER_WRITE = (...ownerField: string[]): AccessRule => ({
  read: "auth",
  write: "owner",
  ownerField,
});

/**
 * Faithful port of firestore.rules. Where a match block split permissions by
 * operation (e.g. create:auth, update:admin) we take the union — the model
 * here has a single write level, so the looser faithful level wins.
 *
 * Key patterns:
 *   allow read: if true                                  → 'public'
 *   allow get/list: if resource.data.X == true           → 'publishedOnly' (+publicField)
 *   allow read: if isAuthenticated()                     → 'auth'
 *   read/write scoped to resource.data.F == auth.uid     → 'owner' (ownerField F)
 *   allow read/write: if isAuthenticated()               → 'self' write
 *   dev-open blocks (read/write: if true)                → 'public' read + write
 *   allow write: if isAdmin()/isHarnessAdmin()           → 'admin'
 */
export const ACCESS_RULES: Record<string, AccessRule> = {
  // ── Identity ─────────────────────────────────────────────────────────────
  users: OWNER_RW("__id"), // doc id is the uid; role fields protected in route
  userMicrosoftTokens: OWNER_RW("userId"),
  userChatChannels: OWNER_RW("__id"),
  userSettings: PUBLIC_RW,

  // ── Core portal collections (firestore.rules: auth read/create/update) ───
  organizations: AUTH_RW,
  opportunities: { read: "auth", write: "public" }, // create: if true in rules
  projects: AUTH_RW,
  "projects/*/milestones": AUTH_RW,
  "projects/*/items": AUTH_RW,
  "projects/*/files": AUTH_RW,
  meetings: AUTH_RW,
  "meetings/*/actionItems": AUTH_RW,
  actionItems: AUTH_RW,
  rocks: AUTH_RW,
  "rocks/*/milestones": AUTH_RW,
  documents: AUTH_RW,
  services: PUBLIC_READ, // public read for marketing
  activities: AUTH_RW,
  notes: AUTH_RW,
  milestones: AUTH_RW,
  rockMilestones: AUTH_RW,

  // ── Affiliate networking (owner = affiliateId) ───────────────────────────
  affiliateBiographies: AUTH_READ_OWNER_WRITE("affiliateId"),
  gainsProfiles: AUTH_READ_OWNER_WRITE("affiliateId"),
  contactSpheres: AUTH_READ_OWNER_WRITE("affiliateId"),
  previousCustomers: AUTH_READ_OWNER_WRITE("affiliateId"),
  oneToOneMeetings: OWNER_RW("initiatorId", "partnerId"),
  referrals: OWNER_RW("referrerId", "recipientId"),
  affiliateStats: OWNER_READ("affiliateId"),
  aiMatchSuggestions: OWNER_RW("affiliateId"),

  // ── Strategic partners (dev-open in rules) ───────────────────────────────
  strategicPartners: PUBLIC_RW,

  // ── Team / settings ──────────────────────────────────────────────────────
  teamMembers: AUTH_READ, // self-update edge case handled by API routes
  "teamMembers/*/onboarding": ADMIN_ONLY, // HR PII (drug screen/background/MVR) — New-Hire-Sync PRD
  newHires: ADMIN_ONLY, // whole doc is HR PII — checklist confirms Entra account exists
  sitePages: ADMIN_ONLY, // public reads via /api/site/* (published only)
  siteProjects: ADMIN_ONLY,
  siteJobs: ADMIN_ONLY,
  siteAnnouncements: ADMIN_ONLY,
  siteNav: ADMIN_ONLY,
  platformSettings: {
    read: "admin",
    write: "admin",
    readIds: ["feature-visibility", "asset-types"],
  },
  "platformSettings/*/notifications": AUTH_READ,
  userAssets: AUTH_READ,
  officeLocations: AUTH_READ,
  conferenceLines: AUTH_READ,
  workforceDepartments: AUTH_READ,
  jobTitles: AUTH_READ,
  businessUnits: AUTH_READ,
  userOrders: AUTH_RW,
  userReceipts: AUTH_RW,
  userIdeas: AUTH_RW,
  userTrainingCerts: OWNER_RW("userId"),
  platformForms: { read: "public", write: "self" },
  platformFormSubmissions: { read: "auth", write: "public" }, // create: if true
  moduleSettings: AUTH_RW,

  // ── Process interviews (harness admin or creator) ───────────────────────
  departments: ADMIN_ONLY,
  processInterviews: OWNER_READ("createdByUid"),
  solutionSpecifications: OWNER_READ("createdByUid"),
  interviewPrds: ADMIN_ONLY,
  adamsAuditLogs: ADMIN_ONLY,
  moduleBuilds: OWNER_READ("requestedByUid"),
  interviewAttachmentFiles: ADMIN_ONLY,
  sitedocsSyncRuns: ADMIN_ONLY,

  // ── License keys ─────────────────────────────────────────────────────────
  softwareKeys: ADMIN_ONLY,
  keyActivations: AUTH_RW,

  // ── White-label ──────────────────────────────────────────────────────────
  whiteLabelDeployments: ADMIN_ONLY,
  deploymentAnalytics: ADMIN_ONLY,
  deploymentAuditLogs: AUTH_RW,


  // ── Calendar & scheduling (dev-open in rules) ────────────────────────────
  calendarEvents: PUBLIC_RW,
  oneToOneQueue: PUBLIC_RW,


  // ── Traction/EOS — auth read/write in rules ──────────────────────────────
  tractionRocks: AUTH_RW,
  tractionScorecardMetrics: AUTH_RW,
  tractionIssues: AUTH_RW,
  tractionTodos: AUTH_RW,
  tractionMeetings: AUTH_RW,
  tractionTeamMembers: AUTH_RW,

  // ── Marketing academy (legacy collections — public read) ─────────────────
  subscriptionTiers: PUBLIC_READ,
  userSubscriptions: OWNER_RW("userId"),
  courseCategories: PUBLIC_READ,
  courses: PUBLIC_READ,
  "courses/*/modules": PUBLIC_READ,
  "courses/*/modules/*/lessons": PUBLIC_READ,
  courseEnrollments: OWNER_RW("userId"),
  lessonProgress: OWNER_RW("userId"),
  assessments: PUBLIC_READ,
  "assessments/*/questions": AUTH_READ,
  assessmentAttempts: OWNER_RW("userId"),
  workshops: PUBLIC_READ,
  workshopRegistrations: OWNER_RW("userId"),
  learningPaths: PUBLIC_READ,
  "learningPaths/*/items": PUBLIC_READ,
  userLearningPaths: OWNER_RW("userId"),
  certificates: PUBLIC_READ, // public verification
  userPerformanceMetrics: OWNER_READ("userId"),
  discussionThreads: AUTH_RW,
  "discussionThreads/*/replies": AUTH_RW,
  quizLeads: { read: "admin", write: "public" }, // public can submit quiz
  quizResults: PUBLIC_RW, // public read (sharing) + public create
  proposals: AUTH_RW,
  proposalTemplates: AUTH_READ,
  blogPosts: PUBLIC_READ,
  blogCategories: PUBLIC_READ,

  // ── AI workforce (owner = userId) ────────────────────────────────────────
  aiEmployees: OWNER_RW("userId"),
  aiChats: OWNER_RW("userId"),
  aiEmployeeChats: OWNER_RW("userId"),

  // ── Site calendars (TV displays — public read, auth write) ───────────────
  siteCalendars: { read: "public", write: "self" },
  siteCalendarItems: { read: "public", write: "self" },

  // ── Harness admin collections ────────────────────────────────────────────
  telegramPlatformCommands: ADMIN_ONLY,
  telegramPlatformEvents: ADMIN_ONLY,
  telegramPlatformUpdates: ADMIN_ONLY,
  backupMetadata: ADMIN_ONLY,
  backupSchedules: ADMIN_ONLY,
  backupStorageProviders: ADMIN_ONLY,
  platformSecrets: ADMIN_ONLY,
  wearableDevices: ADMIN_ONLY,
  wearablePairings: ADMIN_ONLY,
  wearableDrafts: ADMIN_ONLY,
  wearableEvents: ADMIN_ONLY,
  // Served only through /api/public/card, /api/me/business-card and /api/admin/business-cards.
  businessCards: ADMIN_ONLY,
  businessCardLeads: ADMIN_ONLY,
  platformDevTasks: ADMIN_ONLY,
  platformDevReports: ADMIN_ONLY,

  meetingTypes: ADMIN_ONLY,
  navigation_header: ADMIN_ONLY,
  navigation_footer: ADMIN_ONLY,
  navigation_animations: ADMIN_ONLY,
  page_designs: ADMIN_ONLY,
  page_design_history: ADMIN_ONLY,
  page_layout_templates: ADMIN_ONLY,
  page_ai_conversations: ADMIN_ONLY,
  page_ux_reviews: ADMIN_ONLY,
  courseBundles: ADMIN_ONLY,
  coupons: ADMIN_ONLY,
  shoppingCarts: ADMIN_ONLY,
  revenueSettings: ADMIN_ONLY,
  lms_assignments: ADMIN_ONLY,

  // ── Events / marketing content ───────────────────────────────────────────
  eventRegistrations: { read: "admin", write: "public" }, // public can register
  events: PUBLIC_READ,
  heroSlides: PUBLIC_READ,
  images: { read: "publishedOnly", write: "admin", publicField: "isActive" },
  quizQuestions: PUBLIC_READ,
  quizReportTemplates: PUBLIC_READ,
  quizSubmissions: { read: "admin", write: "public" },
  successStories: PUBLIC_READ,
  bugTrackerItems: { read: "auth", write: "self" },

  // ── Adams University LMS (lms_*) ─────────────────────────────────────────
  lms_courses: PUBLISHED_ONLY,
  lms_course_modules: ADMIN_ONLY, // modules were admin-read in firestore.rules
  lms_lessons: { read: "publishedOnly", write: "admin", publicField: "isPreview" },
  lms_categories: PUBLIC_READ,
  lms_workshops: PUBLISHED_ONLY,
  lms_subscription_tiers: PUBLIC_READ,
  lms_enrollments: OWNER_READ("userId"), // writes via /api/academy (adminDb)
  lms_lesson_progress: OWNER_READ("odUserId"),
  lms_quiz_attempts: OWNER_READ("odUserId"),
  lms_assessment_attempts: OWNER_READ("userId"),
  lms_certificates: OWNER_READ("odUserId"),
  lms_settings: AUTH_READ,
  lms_user_badges: OWNER_READ("userId"),
  lms_user_points: OWNER_READ("odUserId"),
  lms_badges: PUBLIC_READ,
  lms_learning_paths: PUBLISHED_ONLY,
  lms_course_purchases: OWNER_READ("odUserId"), // payment updates via API only
  lms_cart_items: OWNER_RW("userId"),
  lms_workshop_registrations: OWNER_RW("userId"),

  // ── Field operations ─────────────────────────────────────────────────────
  vehicleInspections: { read: "owner", write: "self", ownerField: "driverUid" },
  safetyRequests: { read: "owner", write: "self", ownerField: "submittedByUid" },

  // ── Misc portal ──────────────────────────────────────────────────────────
  formSchemas: AUTH_READ,
  formResponses: AUTH_READ,
  onboarding: OWNER_RW("teamMemberId"),
  cronJobs: ADMIN_ONLY,
  syncRuns: ADMIN_ONLY,
  systemChangelog: ADMIN_ONLY, // append-only via /api/system/changelog (CRON_SECRET)
};

export const DEFAULT_RULE: AccessRule = ADMIN_ONLY;

/**
 * Look up the rule for a collection path. Supports subcollection patterns —
 * "courses/abc/modules" matches "courses/*\/modules" — falling back to the
 * top-level collection's rule, then admin-only.
 */
export function ruleFor(collection: string): AccessRule {
  if (ACCESS_RULES[collection]) return ACCESS_RULES[collection];
  const segs = collection.split("/");
  if (segs.length > 1) {
    const pattern = segs.map((s, i) => (i % 2 === 1 ? "*" : s)).join("/");
    if (ACCESS_RULES[pattern]) return ACCESS_RULES[pattern];
  }
  return ACCESS_RULES[segs[0]] ?? DEFAULT_RULE;
}

/** All owner fields for a rule, normalized to an array. */
export function ownerFields(rule: AccessRule): string[] {
  const f = rule.ownerField ?? "userId";
  return Array.isArray(f) ? f : [f];
}
