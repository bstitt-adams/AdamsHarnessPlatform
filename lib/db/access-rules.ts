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
export type WriteLevel = "admin" | "owner" | "self";

export interface AccessRule {
  read: ReadLevel;
  write: WriteLevel;
  /** Field on the doc that identifies the owner (for read:'owner'/write:'owner'). */
  ownerField?: string;
}

/**
 * Derived from firestore.rules — the common patterns there:
 *   allow read: if true                                  → 'public'
 *   allow read: if resource.data.isPublished == true     → 'publishedOnly'
 *   allow read: if request.auth != null                  → 'auth'
 *   allow read/write: if request.auth.uid == userId      → 'owner'
 *   allow write: if isAdmin()                            → 'admin'
 *
 * LMS collections are readable by anyone signed in (published content is
 * also publicly readable so the marketing site works logged-out).
 */
const PUBLISHED_ONLY: AccessRule = { read: "publishedOnly", write: "admin" };
const AUTH_READ: AccessRule = { read: "auth", write: "admin" };
const ADMIN_ONLY: AccessRule = { read: "admin", write: "admin" };
const OWNER_RW = (ownerField = "userId"): AccessRule => ({ read: "owner", write: "owner", ownerField });
const AUTH_READ_OWNER_WRITE = (ownerField = "userId"): AccessRule => ({ read: "auth", write: "owner", ownerField });

export const ACCESS_RULES: Record<string, AccessRule> = {
  // Public marketing content — published docs readable logged-out
  lms_courses: PUBLISHED_ONLY,
  lms_course_modules: PUBLISHED_ONLY,
  lms_lessons: PUBLISHED_ONLY,
  lms_workshops: PUBLISHED_ONLY,
  lms_categories: PUBLISHED_ONLY,
  lms_learning_paths: PUBLISHED_ONLY,
  lms_subscription_tiers: PUBLISHED_ONLY,
  lms_assessments: PUBLISHED_ONLY,
  events: PUBLISHED_ONLY,
  siteCalendars: PUBLISHED_ONLY,
  siteCalendarItems: PUBLISHED_ONLY,

  // Authenticated reads, own-doc writes
  lms_enrollments: AUTH_READ_OWNER_WRITE("userId"),
  lms_lesson_progress: AUTH_READ_OWNER_WRITE("userId"),
  lms_workshop_registrations: AUTH_READ_OWNER_WRITE("userId"),
  lms_certificates: AUTH_READ_OWNER_WRITE("odUserId"),
  lms_assessment_attempts: AUTH_READ_OWNER_WRITE("userId"),
  lms_cart_items: AUTH_READ_OWNER_WRITE("userId"),
  lms_purchases: AUTH_READ_OWNER_WRITE("userId"),
  calendarEvents: AUTH_READ,
  eventRegistrations: AUTH_READ_OWNER_WRITE("userId"),

  // Portal data — authenticated read, admin write
  teamMembers: AUTH_READ,
  tractionTodos: AUTH_READ,
  tractionRocks: AUTH_READ,
  tractionIssues: AUTH_READ,
  tractionMeetings: AUTH_READ,
  tractionScorecardMetrics: AUTH_READ,
  tractionTeamMembers: AUTH_READ,
  projects: AUTH_READ,
  opportunities: AUTH_READ,
  meetings: AUTH_READ,
  actionItems: AUTH_READ,
  rocks: AUTH_READ,
  documents: AUTH_READ,
  services: AUTH_READ,
  certifications: AUTH_READ,
  activities: AUTH_READ,
  notes: AUTH_READ,
  milestones: AUTH_READ,
  platformDevTasks: AUTH_READ,
  bugTrackerItems: AUTH_READ,
  formSchemas: AUTH_READ,
  formResponses: AUTH_READ,

  // Owner-only
  users: OWNER_RW(),
  userMicrosoftTokens: OWNER_RW(),
  userChatChannels: OWNER_RW(),
  onboarding: OWNER_RW("teamMemberId"),
  bookings: AUTH_READ_OWNER_WRITE("userId"),
  teamMemberAvailability: AUTH_READ_OWNER_WRITE("teamMemberId"),
  oneToOneQueue: AUTH_READ_OWNER_WRITE("teamMemberId"),

  // Everything else defaults to admin-only (no entry needed)
  platformSecrets: ADMIN_ONLY,
  platformSettings: ADMIN_ONLY,
  cronJobs: ADMIN_ONLY,
  syncRuns: ADMIN_ONLY,
};

export const DEFAULT_RULE: AccessRule = ADMIN_ONLY;

export function ruleFor(collection: string): AccessRule {
  // Strip subcollection path — rules are keyed by top-level collection
  const top = collection.split("/")[0];
  return ACCESS_RULES[top] ?? DEFAULT_RULE;
}
