import { NextRequest } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { COLLECTIONS, type ReceiptAttachment } from "@/lib/schema";
import { MicrosoftGraphClient } from "@/lib/microsoft-graph";
import { EMAIL_ACCOUNTS } from "@/lib/email-service";
import { isPlatformReceiptEmail } from "@/lib/receipts/receipt-rules";

/**
 * GET /api/cron/receipt-import
 *
 * Cron: scans every teamMembers doc with `receiptSyncEnabled === true` and imports
 * receipt-looking emails from that member's mailbox — extracts
 * merchant/amount/date/category/tags, pulls attachments as base64, and creates
 * userReceipts docs owned by that member. `RECEIPT_IMPORT_USER_EMAIL` forces a
 * single mailbox (testing / manual runs).
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}` — same convention as the other
 * cron routes.
 *
 * Graph access uses app-only client credentials:
 *   GRAPH_TENANT_ID (or ENTRA_TENANT_ID), GRAPH_CLIENT_ID (or ENTRA_CLIENT_ID),
 *   GRAPH_CLIENT_SECRET — app registration needs Mail.Read application permission.
 *
 * Optional env: RECEIPT_IMPORT_FOLDER (default inbox).
 * Query param ?hours=N overrides the 36h lookback.
 */

const RECEIPT_KEYWORDS = [
  "receipt",
  "invoice",
  "order confirmation",
  "order summary",
  "purchase",
  "your order",
  "e-receipt",
  "ereceipt",
  "transaction",
  "payment received",
  "payment confirmation",
  "order #",
  "order number",
  "thank you for your order",
];

const CATEGORY_RULES: [RegExp, string][] = [
  [/shell|exxon|chevron|circle ?k|sheetz|wawa|speedway|marathon|7-eleven|pilot|loves|quiktrip|fuel/i, "Fuel"],
  [/grubhub|doordash|uber ?eats|restaurant|mcdonald|chick-fil|subway|starbucks|dunkin|pizza|chipotle|wendy|taco bell|waffle|diner|cafe|meal/i, "Meals"],
  [/harbor ?freight|milwaukee|dewalt|makita|greenlee|klein|ridgid|ryobi|grainger|tool\b/i, "Tools"],
  [/home ?depot|lowe'?s|graybar|rexel|border states|gexpro|electrical suppl|lumber|hardware|menards|building material|supply\b/i, "Materials"],
  [/safety|ppe|hard ?hat|vest|glove|osha|msa safety|honeywell|\b3m\b/i, "Safety Equipment"],
  [/marriott|hilton|holiday inn|hotel|motel|airbnb|delta|united|american air|southwest|airline|flight|lodging|ihg|wyndham/i, "Travel/Lodging"],
  [/staples|office ?depot|amazon business|office supplies|ink|toner|paper/i, "Office Supplies"],
  [/course|training|certification|seminar|class|udemy|coursera|jj ?keller/i, "Training"],
];

const MAX_FILE_BYTES = 650 * 1024;
const MAX_TOTAL_BYTES = 800 * 1024;
const ATTACH_TYPES = /^(image\/|application\/pdf)/i;

function looksLikeReceipt(subject: string, preview: string, hasAttachments: boolean): boolean {
  const s = (subject || "").toLowerCase();
  if (RECEIPT_KEYWORDS.some((k) => s.includes(k))) return true;
  const p = (preview || "").toLowerCase();
  return hasAttachments && RECEIPT_KEYWORDS.some((k) => p.includes(k));
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#36;|&dollar;/gi, "$")
    .replace(/\s+/g, " ");
}

function extractAmount(text: string): number | null {
  const labelled = [
    /(?:grand\s*total|order\s*total|amount\s*(?:due|paid|charged)|total\s*(?:due|charged|amount|price)?|charged|subtotal)[^\d$]{0,30}\$?\s*([\d,]+\.\d{2})/gi,
    /\$\s*([\d,]+\.\d{2})\s*(?:total|charged|paid)/gi,
  ];
  for (const re of labelled) {
    let m: RegExpExecArray | null;
    let best = 0;
    while ((m = re.exec(text))) {
      const v = parseFloat(m[1].replace(/,/g, ""));
      if (v > best && v <= 50000) best = v;
    }
    if (best > 0) return best;
  }
  let fallback = 0;
  const all = /\$\s*([\d,]+\.\d{2})/g;
  let m: RegExpExecArray | null;
  while ((m = all.exec(text))) {
    const v = parseFloat(m[1].replace(/,/g, ""));
    if (v > fallback && v <= 50000) fallback = v;
  }
  return fallback > 0 ? fallback : null;
}

function categorize(haystack: string): string {
  for (const [re, cat] of CATEGORY_RULES) {
    if (re.test(haystack)) return cat;
  }
  return "Other";
}

function extractPayment(text: string): string {
  const m =
    /(visa|mastercard|master ?card|amex|american express|discover)[^0-9]{0,15}(?:x+|•+|\*+|\s)\s*(\d{4})/i.exec(
      text,
    );
  if (m) return `Card ••${m[2]}`;
  if (/\bpaid in cash|\bcash\b/i.test(text)) return "Cash";
  if (/\bcheck\b/i.test(text)) return "Check";
  return "";
}

function merchantName(fromName: string, fromAddress: string): string {
  if (fromName && !/noreply|no-reply|notifications?|mailer|donotreply/i.test(fromName)) {
    return fromName.trim().slice(0, 80);
  }
  const domain = (fromAddress.split("@")[1] || "").toLowerCase();
  const sld = domain.split(".").slice(-2)[0] || domain;
  return sld.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

async function getAppToken(): Promise<string> {
  const tenant = process.env.GRAPH_TENANT_ID || process.env.ENTRA_TENANT_ID;
  const clientId = process.env.GRAPH_CLIENT_ID || process.env.ENTRA_CLIENT_ID;
  const clientSecret = process.env.GRAPH_CLIENT_SECRET;
  if (!tenant || !clientId || !clientSecret) {
    throw new Error("Graph credentials not configured (GRAPH_CLIENT_SECRET/GRAPH_CLIENT_ID/GRAPH_TENANT_ID)");
  }
  const res = await fetch(
    `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "client_credentials",
        scope: "https://graph.microsoft.com/.default",
      }),
    },
  );
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(`Graph token failed: ${data.error_description || res.status}`);
  }
  return data.access_token;
}

interface MemberTarget {
  id: string;
  name: string;
  email: string;
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return Response.json({ error: "Cron secret not configured." }, { status: 503 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }
  if (!adminDb) {
    return Response.json({ error: "Database service unavailable" }, { status: 503 });
  }

  const folder = process.env.RECEIPT_IMPORT_FOLDER || "inbox";
  const hours = Math.min(
    Math.max(Number(request.nextUrl.searchParams.get("hours")) || 36, 1),
    24 * 30,
  );
  const sinceIso = new Date(Date.now() - hours * 3600 * 1000).toISOString();
  const forcedEmail = (process.env.RECEIPT_IMPORT_USER_EMAIL || "").toLowerCase();

  try {
    const token = await getAppToken();
    const graph = new MicrosoftGraphClient(token);

    // Per-employee opt-in: members flagged receiptSyncEnabled.
    const tmSnap = await adminDb.collection(COLLECTIONS.TEAM_MEMBERS).get();
    const targets: MemberTarget[] = tmSnap.docs
      .map((d) => {
        const v = d.data() as {
          firstName?: string;
          lastName?: string;
          emailPrimary?: string;
          receiptSyncEnabled?: boolean;
        };
        return {
          id: d.id,
          name: `${v.firstName || ""} ${v.lastName || ""}`.trim(),
          email: (v.emailPrimary || "").toLowerCase(),
          enabled: v.receiptSyncEnabled === true,
        };
      })
      .filter((m) => m.email && (forcedEmail ? m.email === forcedEmail : m.enabled))
      .map(({ id, name, email }) => ({ id, name, email }));

    if (!targets.length) {
      return Response.json({ imported: 0, targets: [], note: "no members with receiptSyncEnabled" });
    }

    // Active project names for jobsite matching
    const projSnap = await adminDb
      .collection(COLLECTIONS.PROJECTS)
      .where("status", "==", "active")
      .get()
      .catch(() => null);
    const projectNames = (projSnap?.docs || [])
      .map((d) => (d.data().name as string) || "")
      .filter((n) => n.length >= 4);

    const receiptsCol = adminDb.collection(COLLECTIONS.USER_RECEIPTS);
    const existing = await receiptsCol.where("sourceMessageId", "!=", "").get();
    const seenMessageIds = new Set(
      existing.docs.map((d) => d.data().sourceMessageId as string),
    );

    const results: Record<string, unknown>[] = [];
    for (const member of targets) {
      const stats: Record<string, unknown> = {
        email: member.email,
        scanned: 0,
        candidates: 0,
        imported: 0,
        skippedDuplicate: 0,
        skippedPlatformCopy: 0,
      };
      const errors: string[] = [];
      const listRes = await graph.getUserEmails(
        member.email,
        folder,
        50,
        `receivedDateTime ge ${sinceIso}`,
      );
      if (!listRes.success || !listRes.data) {
        results.push({ ...stats, error: `mailbox read failed: ${listRes.error}` });
        continue;
      }

      for (const msg of listRes.data.value) {
        (stats.scanned as number)++;
        if (!msg.id || seenMessageIds.has(msg.id)) {
          if (msg.id) (stats.skippedDuplicate as number)++;
          continue;
        }
        // A copy the platform emailed for a receipt it already holds: importing it would duplicate that receipt.
        if (
          isPlatformReceiptEmail(
            { subject: msg.subject, preview: msg.bodyPreview, from: msg.from?.emailAddress?.address },
            EMAIL_ACCOUNTS.adams.email,
          )
        ) {
          (stats.skippedPlatformCopy as number)++;
          continue;
        }
        if (!looksLikeReceipt(msg.subject || "", msg.bodyPreview || "", !!msg.hasAttachments)) {
          continue;
        }
        (stats.candidates as number)++;

        try {
          const full = await graph.getUserEmail(member.email, msg.id);
          const body = stripHtml(full.data?.body?.content || msg.bodyPreview || "");
          const haystack = `${msg.subject} ${body}`;

          const amount = extractAmount(haystack);
          const category = categorize(haystack);
          const fromAddr = (msg.from?.emailAddress?.address || "").toLowerCase();
          const payment = extractPayment(body);
          const jobsite = projectNames.find((n) =>
            haystack.toLowerCase().includes(n.toLowerCase()),
          );
          const domainSld = (fromAddr.split("@")[1] || "").split(".").slice(-2)[0] || "";
          const tags = [
            "email-import",
            category.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
            domainSld.replace(/[^a-z0-9-]/g, ""),
            (msg.receivedDateTime || "").slice(0, 7),
          ].filter(Boolean);

          const attachments: ReceiptAttachment[] = [];
          if (msg.hasAttachments) {
            const attRes = await graph.getMessageAttachments(msg.id, member.email);
            let totalBytes = 0;
            for (const a of attRes.data?.value || []) {
              if (a["@odata.type"] !== "#microsoft.graph.fileAttachment") continue;
              if (!a.contentBytes || !ATTACH_TYPES.test(a.contentType)) continue;
              const bytes = Math.round((a.contentBytes.length * 3) / 4);
              if (bytes > MAX_FILE_BYTES || totalBytes + bytes > MAX_TOTAL_BYTES) continue;
              totalBytes += bytes;
              attachments.push({
                name: a.name || "attachment",
                mimeType: a.contentType,
                dataBase64: `data:${a.contentType};base64,${a.contentBytes}`,
              });
            }
          }

          await receiptsCol.add({
            requesterTeamMemberId: member.id,
            requesterName: member.name || member.email,
            requesterEmail: member.email,
            merchant: merchantName(msg.from?.emailAddress?.name || "", fromAddr),
            amount: amount ?? 0,
            purchaseDate: (msg.receivedDateTime || "").slice(0, 10),
            category,
            paymentMethod: payment,
            jobsite: jobsite || "",
            orderNumber: "",
            notes: msg.subject || "",
            tags,
            attachments,
            importedFrom: "email",
            sourceMessageId: msg.id,
            sourceEmailFrom: fromAddr,
            sourceEmailSubject: msg.subject || "",
            createdAt: new Date(),
            updatedAt: new Date(),
          });
          seenMessageIds.add(msg.id);
          (stats.imported as number)++;
        } catch (err) {
          errors.push(`${msg.id}: ${err instanceof Error ? err.message : "import failed"}`);
        }
      }
      if (errors.length) stats.errors = errors.slice(0, 10);
      results.push(stats);
    }

    return Response.json({
      targets: targets.map((t) => t.email),
      folder,
      lookbackHours: hours,
      results,
    });
  } catch (err) {
    console.error("receipt-import cron error:", err);
    return Response.json(
      { error: err instanceof Error ? err.message : "Import failed" },
      { status: 500 },
    );
  }
}
