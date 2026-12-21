/**
 * Teams Bot Framework messaging endpoint.
 * POST /api/teams/messages
 *
 * Bot Framework delivers activities here with a Bearer JWT issued by
 * api.botframework.com for this bot's app registration. We validate it,
 * ack immediately, and process async (Hermes interpretation exceeds the
 * connector's response window), replying via the activity's serviceUrl.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/lib/firebase-admin";
import { isRateLimited } from "@/lib/adams-harness/rate-limit";
import { getBotToken, sendTeamsActivity, verifyBotFrameworkJwt, type TeamsPlatformConfig } from "@/lib/teams-bot";
import { handleTeamsPlatformMessage } from "@/lib/teams-platform";

const activitySchema = z.object({
  type: z.string().max(40),
  id: z.string().max(200).optional(),
  text: z.string().max(4000).optional(),
  channelId: z.string().max(40).optional(),
  from: z.object({
    id: z.string().max(200).optional(),
    name: z.string().max(200).optional(),
    aadObjectId: z.string().max(64).optional(),
  }).optional(),
  conversation: z.object({ id: z.string().max(300) }).optional(),
  serviceUrl: z.string().url().max(500).optional(),
  replyToId: z.string().max(200).optional(),
});

async function loadConfig(): Promise<TeamsPlatformConfig> {
  if (!adminDb) return {};
  return ((await adminDb.collection("platformSecrets").doc("teams").get()).data() || {}) as TeamsPlatformConfig;
}

export async function POST(request: NextRequest) {
  const config = await loadConfig();
  if (!config.enabled || !config.appId) {
    return NextResponse.json({ error: "Teams bot is not configured" }, { status: 503 });
  }
  if (!(await verifyBotFrameworkJwt(request.headers.get("authorization"), config.appId))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rawBody = await request.text();
  if (rawBody.length > 64000) {
    return NextResponse.json({ error: "Activity too large" }, { status: 413 });
  }
  let activity: z.infer<typeof activitySchema>;
  try {
    activity = activitySchema.parse(JSON.parse(rawBody));
  } catch {
    return NextResponse.json({ error: "Invalid activity" }, { status: 400 });
  }

  // Only Teams message activities with text are processed; everything else
  // (conversationUpdate, typing, other channels) is acked and ignored.
  if (activity.channelId !== "msteams" || activity.type !== "message" ||
      !activity.text?.trim() || !activity.id || !activity.serviceUrl || !activity.conversation?.id) {
    return NextResponse.json({ ok: true });
  }
  const aadObjectId = activity.from?.aadObjectId;
  if (!aadObjectId || !/^[0-9a-fA-F-]{36}$/.test(aadObjectId)) {
    // Non-Entra senders (guest accounts) can't be linked to a platform identity.
    return NextResponse.json({ ok: true });
  }
  if (isRateLimited(`teams-message:${aadObjectId}`, 20, 60_000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const serviceUrl = activity.serviceUrl;
  const conversationId = activity.conversation.id;
  const replyToId = activity.replyToId;
  const actId = activity.id;
  const text = activity.text.trim();

  void (async () => {
    const send = async (message: string) => {
      if (!config.appSecret) return;
      const token = await getBotToken(config.appId!, config.appSecret);
      // Teams renders \n as literal text in message payloads — line breaks need <br>.
      const html = message.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
      for (let offset = 0; offset < html.length; offset += 5000) {
        await sendTeamsActivity(serviceUrl, conversationId, replyToId, html.slice(offset, offset + 5000), token);
      }
    };
    try {
      const reply = await handleTeamsPlatformMessage(config, {
        id: actId, aadObjectId, conversationId, text,
      });
      if (reply) await send(reply);
    } catch (error) {
      console.error("Teams platform message failed", { activityId: actId, errorType: error instanceof Error ? error.name : "unknown" });
      try {
        await send("That request could not be completed. Nothing was changed.");
      } catch {
        // ignore reply errors
      }
    }
  })();

  return NextResponse.json({ ok: true });
}
