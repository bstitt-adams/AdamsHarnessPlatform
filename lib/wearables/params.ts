import { HttpError } from "@/lib/adams-harness/server-store";
import type { Agent } from "./alerts";
import { agentSchema, sessionIdSchema } from "./policy";

/** Validates the {agent}/{id} path segments shared by the session routes. */
export async function sessionParams(params: Promise<{ agent: string; id: string }>): Promise<{ agent: Agent; id: string }> {
  const raw = await params;
  const agent = agentSchema.safeParse(raw.agent);
  const id = sessionIdSchema.safeParse(raw.id);
  if (!agent.success || !id.success) throw new HttpError(404, "Session not found");
  return { agent: agent.data, id: id.data };
}
