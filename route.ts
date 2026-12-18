import { after, NextResponse } from "next/server";
import type { ImageInput } from "@/lib/ai";
import { appUrl, describeResult, ingestMessage } from "@/lib/intake";
import { readableSlackText, slackApi, slackUserName, verifySlackSignature } from "@/lib/slack";

export const runtime = "nodejs";
export const maxDuration = 60;

type SlackFile = { mimetype?: string; url_private?: string; size?: number };
type SlackMessage = { ts: string; text?: string; user?: string; thread_ts?: string; files?: SlackFile[]; bot_id?: string };

/**
 * Slack Events API endpoint. Three ways to log a request:
 * 1. React to any message with the capture emoji (default :pushpin:).
 * 2. Mention the bot with the request, or mention it in a thread with "log this" to log the thread's first message.
 * 3. Send the bot a direct message.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifySlackSignature(raw, req.headers.get("x-slack-request-timestamp"), req.headers.get("x-slack-signature"))) {
    return new NextResponse("Invalid signature", { status: 401 });
  }
  const body = JSON.parse(raw);

  if (body.type === "url_verification") return NextResponse.json({ challenge: body.challenge });
  // Slack retries if we were slow. The first delivery is already being handled.
  if (req.headers.get("x-slack-retry-num")) return new NextResponse("ok");
  if (body.type !== "event_callback") return new NextResponse("ok");

  const event = body.event;
  // Slack wants an answer within 3 seconds, so the AI work runs after the response.
  after(async () => {
    try {
      await handleEvent(event);
    } catch (err) {
      console.error("Slack intake failed", err);
    }
  });
  return new NextResponse("ok");
}

async function handleEvent(event: Record<string, any>) {
  const emoji = process.env.SLACK_CAPTURE_EMOJI || "pushpin";

  if (event.type === "reaction_added" && event.reaction === emoji && event.item?.type === "message") {
    const channel: string = event.item.channel;
    const message = await fetchMessage(channel, event.item.ts);
    if (!message) return;
    await logAndReply(channel, message, await slackUserName(event.user));
    return;
  }

  if (event.type === "app_mention" && !event.bot_id) {
    const channel: string = event.channel;
    const ownText = String(event.text || "").replace(/<@[A-Z0-9]+>/g, "").trim();
    // "@bot log this" inside a thread logs the thread's first message.
    if (event.thread_ts && ownText.length < 25) {
      const parent = await fetchMessage(channel, event.thread_ts);
      if (parent) {
        await logAndReply(channel, parent, await slackUserName(event.user));
        return;
      }
    }
    await logAndReply(channel, { ...event, text: ownText } as SlackMessage, await slackUserName(event.user));
    return;
  }

  if (event.type === "message" && event.channel_type === "im" && !event.bot_id && !event.subtype) {
    await logAndReply(event.channel, event as SlackMessage, await slackUserName(event.user));
  }
}

async function fetchMessage(channel: string, ts: string): Promise<SlackMessage | null> {
  const data = await slackApi<{ ok: boolean; messages: SlackMessage[] }>("conversations.replies", {
    channel,
    ts,
    limit: 200,
  });
  return data.messages.find((m) => m.ts === ts) ?? null;
}

async function logAndReply(channel: string, message: SlackMessage, loggedBy: string | null) {
  const [text, sender, permalink, images] = await Promise.all([
    readableSlackText(message.text || ""),
    slackUserName(message.user),
    slackApi<{ ok: boolean; permalink: string }>("chat.getPermalink", { channel, message_ts: message.ts })
      .then((d) => d.permalink)
      .catch(() => null),
    slackImages(message.files),
  ]);

  const result = await ingestMessage({
    source: "slack",
    sourceRef: `${channel}:${message.ts}`,
    sourceLink: permalink,
    sender,
    text,
    images,
    receivedAt: new Date(Number(message.ts) * 1000),
    createdBy: loggedBy ? `Slack (${loggedBy})` : "Slack",
  });

  await slackApi("chat.postMessage", {
    channel,
    thread_ts: message.thread_ts || message.ts,
    text: describeResult(result, appUrl()),
    unfurl_links: false,
  });
}

async function slackImages(files: SlackFile[] | undefined): Promise<ImageInput[]> {
  const allowed = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;
  const images: ImageInput[] = [];
  for (const file of files ?? []) {
    if (images.length >= 3) break;
    const type = allowed.find((t) => t === file.mimetype);
    if (!type || !file.url_private || (file.size ?? 0) > 5_000_000) continue;
    const res = await fetch(file.url_private, { headers: { Authorization: `Bearer ${process.env.SLACK_BOT_TOKEN}` } });
    if (!res.ok) continue;
    images.push({ mediaType: type, base64: Buffer.from(await res.arrayBuffer()).toString("base64") });
  }
  return images;
}
