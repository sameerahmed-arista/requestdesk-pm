import { createHmac, timingSafeEqual } from "node:crypto";

/** Checks Slack's request signature so only Slack can call the webhook. */
export function verifySlackSignature(rawBody: string, timestamp: string | null, signature: string | null): boolean {
  const secret = process.env.SLACK_SIGNING_SECRET;
  if (!secret || !timestamp || !signature) return false;
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > 60 * 5) return false;
  const expected = "v0=" + createHmac("sha256", secret).update(`v0:${timestamp}:${rawBody}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

type SlackResponse = { ok: boolean; error?: string; [key: string]: unknown };

export async function slackApi<T extends SlackResponse = SlackResponse>(
  method: string,
  params: Record<string, string | number | boolean | undefined>,
): Promise<T> {
  const token = process.env.SLACK_BOT_TOKEN;
  if (!token) throw new Error("SLACK_BOT_TOKEN is not set");
  const isRead = ["conversations.replies", "users.info", "chat.getPermalink"].includes(method);
  let res: Response;
  if (isRead) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined) qs.set(k, String(v));
    res = await fetch(`https://slack.com/api/${method}?${qs}`, { headers: { Authorization: `Bearer ${token}` } });
  } else {
    res = await fetch(`https://slack.com/api/${method}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(params),
    });
  }
  const data = (await res.json()) as T;
  if (!data.ok) throw new Error(`Slack ${method} failed: ${data.error}`);
  return data;
}

export async function slackUserName(userId: string | undefined): Promise<string | null> {
  if (!userId) return null;
  try {
    const data = await slackApi<{ ok: boolean; user: { real_name?: string; name?: string } }>("users.info", { user: userId });
    return data.user.real_name || data.user.name || null;
  } catch {
    return null;
  }
}

/** Replaces Slack's <@U123> and <url|label> markup with readable text. */
export async function readableSlackText(text: string): Promise<string> {
  const ids = Array.from(new Set(Array.from(text.matchAll(/<@([A-Z0-9]+)>/g), (m) => m[1])));
  let out = text;
  for (const id of ids) {
    const name = await slackUserName(id);
    out = out.replaceAll(`<@${id}>`, `@${name ?? id}`);
  }
  return out
    .replace(/<(https?:\/\/[^|>]+)\|([^>]+)>/g, "$2 ($1)")
    .replace(/<(https?:\/\/[^>]+)>/g, "$1")
    .replace(/<#[A-Z0-9]+\|([^>]+)>/g, "#$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}
