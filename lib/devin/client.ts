import { z } from "zod";

const API_ROOT = "https://api.devin.ai/v3/organizations";

export class DevinError extends Error {
  constructor(
    public readonly kind: "not_configured" | "upstream" | "invalid_response",
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "DevinError";
  }
}

export type DevinConfig = { apiKey: string; orgId: string };

/**
 * Service-user key from platformSecrets/devin (env DEVIN_API_KEY as fallback);
 * org id from the caller's settings or env DEVIN_ORG_ID.
 */
export async function resolveDevinConfig(orgId?: string): Promise<DevinConfig | null> {
  let apiKey = process.env.DEVIN_API_KEY?.trim() || "";
  try {
    const { adminDb } = await import("@/lib/firebase-admin");
    if (adminDb) {
      const secret = (await adminDb.collection("platformSecrets").doc("devin").get()).data() as
        | { apiKey?: string }
        | undefined;
      apiKey = secret?.apiKey?.trim() || apiKey;
    }
  } catch {
    // Fall through to env config when the secret store is unavailable.
  }
  const org = orgId?.trim() || process.env.DEVIN_ORG_ID?.trim() || "";
  return apiKey && org ? { apiKey, orgId: org } : null;
}

const sessionSchema = z.object({
  session_id: z.string(),
  status: z.string(),
  status_detail: z.string().nullish(),
  title: z.string().nullish(),
  url: z.string().nullish(),
  updated_at: z.number().nullish(),
  created_at: z.number().nullish(),
  acus_consumed: z.number().nullish(),
  is_archived: z.boolean().nullish(),
  tags: z.array(z.string()).nullish(),
  pull_requests: z.array(z.object({ pr_url: z.string(), pr_state: z.string().nullish() })).nullish(),
});
export type DevinSession = z.infer<typeof sessionSchema>;

const messageSchema = z.object({
  event_id: z.string(),
  source: z.string(),
  message: z.string(),
  created_at: z.number(),
});
export type DevinMessage = z.infer<typeof messageSchema>;

const page = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), end_cursor: z.string().nullish(), has_next_page: z.boolean().nullish() });

async function call<T>(
  config: DevinConfig,
  path: string,
  schema: z.ZodType<T>,
  init?: { method?: "POST"; body?: unknown },
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_ROOT}/${encodeURIComponent(config.orgId)}/sessions${path}`, {
      method: init?.method ?? "GET",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(20_000),
      redirect: "error",
    });
  } catch {
    throw new DevinError("upstream", "Devin request failed or timed out.");
  }
  if (!response.ok) {
    throw new DevinError("upstream", `Devin returned status ${response.status}.`, response.status);
  }
  const parsed = schema.safeParse(await response.json().catch(() => undefined));
  if (!parsed.success) throw new DevinError("invalid_response", "Devin response failed validation.");
  return parsed.data;
}

const devinId = (id: string) => encodeURIComponent(id.startsWith("devin-") ? id : `devin-${id}`);

export function listDevinSessions(config: DevinConfig, opts: { updatedAfter?: number; first?: number } = {}) {
  const query = new URLSearchParams({ first: String(opts.first ?? 25) });
  if (opts.updatedAfter) query.set("updated_after", String(opts.updatedAfter));
  return call(config, `?${query}`, page(sessionSchema)).then((p) => p.items);
}

export function getDevinSession(config: DevinConfig, id: string) {
  return call(config, `/${devinId(id)}`, sessionSchema);
}

/** Chronological; follows cursors up to `max` messages. */
export async function listDevinMessages(config: DevinConfig, id: string, max = 400): Promise<DevinMessage[]> {
  const out: DevinMessage[] = [];
  let after: string | undefined;
  while (out.length < max) {
    const query = new URLSearchParams({ first: "200" });
    if (after) query.set("after", after);
    const p = await call(config, `/${devinId(id)}/messages?${query}`, page(messageSchema));
    out.push(...p.items);
    if (!p.has_next_page || !p.end_cursor) break;
    after = p.end_cursor;
  }
  return out;
}

/** Resumes the session automatically if it was suspended. */
export function sendDevinMessage(config: DevinConfig, id: string, message: string) {
  return call(config, `/${devinId(id)}/messages`, sessionSchema, { method: "POST", body: { message } });
}

export function createDevinSession(
  config: DevinConfig,
  input: { prompt: string; maxAcu: number; repo: string; tags: string[]; title?: string },
) {
  return call(config, "", sessionSchema, {
    method: "POST",
    body: {
      prompt: input.prompt,
      max_acu_limit: input.maxAcu,
      repos: [input.repo],
      tags: input.tags,
      ...(input.title ? { title: input.title } : {}),
    },
  });
}

/** Archives the session and puts it to sleep; it stays resumable. */
export function archiveDevinSession(config: DevinConfig, id: string) {
  return call(config, `/${devinId(id)}/archive`, z.unknown(), { method: "POST" });
}
