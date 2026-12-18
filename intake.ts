import { extractRequests, type ClientRef, type ImageInput } from "@/lib/ai";
import { SOURCE_LABELS, type Source } from "@/lib/constants";
import { query, queryOne } from "@/lib/db";

/** Requests below this AI confidence, or with no client matched, land in the Review inbox. */
const REVIEW_BELOW = 0.75;

export type IngestInput = {
  source: Source;
  /** A stable ID from the source (Slack ts, Gmail message ID ...). Stops duplicates. */
  sourceRef?: string | null;
  sourceLink?: string | null;
  sender?: string | null;
  text?: string;
  images?: ImageInput[];
  receivedAt?: Date;
  /** Who logged it in the app (email), or the integration name. */
  createdBy: string;
  /** Pre-selected client from the Capture form, overrides the AI's guess. */
  clientId?: number | null;
};

export type IngestResult =
  | { status: "duplicate" }
  | { status: "no_request"; messageId: number }
  | { status: "logged"; messageId: number; requests: { id: number; title: string; clientName: string | null; needsReview: boolean }[] }
  | { status: "fallback"; messageId: number; requests: { id: number; title: string; clientName: string | null; needsReview: boolean }[]; error: string };

export async function ingestMessage(input: IngestInput): Promise<IngestResult> {
  const receivedAt = input.receivedAt ?? new Date();
  const text = (input.text ?? "").slice(0, 30000);

  // 1. Store the raw message first. If it is already stored, stop.
  const message = await queryOne<{ id: number }>(
    `insert into intake_messages (source, source_ref, source_link, sender, raw_text, received_at)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (source, source_ref) where source_ref is not null do nothing
     returning id`,
    [input.source, input.sourceRef ?? null, input.sourceLink ?? null, input.sender ?? null, text, receivedAt.toISOString()],
  );
  if (!message) return { status: "duplicate" };

  const clients = await query<ClientRef>(`select id, name, aliases, site_url from clients order by name`);

  // 2. Let the AI pull out the requests.
  let extracted;
  try {
    extracted = await extractRequests({
      text,
      images: input.images,
      sourceLabel: SOURCE_LABELS[input.source],
      sender: input.sender,
      receivedAt,
      clients,
    });
  } catch (err) {
    // 3a. AI failed: still log one request with the whole message so nothing gets lost.
    const error = err instanceof Error ? err.message : String(err);
    await query(`update intake_messages set outcome = 'failed', error = $2 where id = $1`, [message.id, error.slice(0, 2000)]);
    const preview = text.replace(/\s+/g, " ").slice(0, 70) || "screenshot";
    const created = await insertRequest({
      title: `Check message from ${SOURCE_LABELS[input.source]}: ${preview}`,
      details: text,
      clientId: input.clientId ?? null,
      priority: "Normal",
      dueDate: null,
      requestedBy: input.sender ?? null,
      pageUrl: null,
      confidence: null,
      needsReview: true,
      input,
      messageId: message.id,
    });
    return { status: "fallback", messageId: message.id, requests: [created], error };
  }

  if (extracted.length === 0) {
    await query(`update intake_messages set outcome = 'no_request' where id = $1`, [message.id]);
    return { status: "no_request", messageId: message.id };
  }

  // 3b. Save each request.
  const byName = new Map(clients.map((c) => [c.name.toLowerCase(), c]));
  const forced = input.clientId ? clients.find((c) => c.id === input.clientId) ?? null : null;
  const requests = [];
  for (const r of extracted) {
    const client = forced ?? (r.client_name ? byName.get(r.client_name.toLowerCase()) ?? null : null);
    requests.push(
      await insertRequest({
        title: r.title,
        details: r.details,
        clientId: client?.id ?? null,
        priority: r.priority,
        dueDate: r.due_date,
        requestedBy: r.requested_by ?? input.sender ?? null,
        pageUrl: r.page_url,
        confidence: r.confidence,
        needsReview: !client || r.confidence < REVIEW_BELOW,
        input,
        messageId: message.id,
      }),
    );
  }
  await query(`update intake_messages set outcome = 'logged' where id = $1`, [message.id]);
  return { status: "logged", messageId: message.id, requests };
}

async function insertRequest(r: {
  title: string;
  details: string;
  clientId: number | null;
  priority: string;
  dueDate: string | null;
  requestedBy: string | null;
  pageUrl: string | null;
  confidence: number | null;
  needsReview: boolean;
  input: IngestInput;
  messageId: number;
}) {
  const row = await queryOne<{ id: number; title: string; client_name: string | null; needs_review: boolean }>(
    `with inserted as (
       insert into requests (title, details, client_id, priority, due_date, requested_by, page_url,
                             source, source_link, message_id, ai_confidence, needs_review, created_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       returning id, title, client_id, needs_review
     )
     select inserted.id, inserted.title, inserted.needs_review, clients.name as client_name
     from inserted left join clients on clients.id = inserted.client_id`,
    [
      r.title,
      r.details,
      r.clientId,
      r.priority,
      r.dueDate,
      r.requestedBy,
      r.pageUrl,
      r.input.source,
      r.input.sourceLink ?? null,
      r.messageId,
      r.confidence,
      r.needsReview,
      r.input.createdBy,
    ],
  );
  if (!row) throw new Error("Could not save the request");
  await query(`insert into request_events (request_id, actor, action) values ($1, $2, $3)`, [
    row.id,
    r.input.createdBy,
    `Logged from ${SOURCE_LABELS[r.input.source]}`,
  ]);
  return { id: row.id, title: row.title, clientName: row.client_name, needsReview: row.needs_review };
}

/** Short summary for chat replies, e.g. in Slack or Google Chat. */
export function describeResult(result: IngestResult, appUrl: string): string {
  switch (result.status) {
    case "duplicate":
      return "This message is already logged.";
    case "no_request":
      return "I read this message but found no change request in it, so nothing was logged.";
    case "logged":
    case "fallback": {
      const lines = result.requests.map((r) => {
        const client = r.clientName ?? "client not matched";
        const flag = r.needsReview ? " (needs review)" : "";
        return `• ${r.title} [${client}]${flag} ${appUrl}/requests/${r.id}`;
      });
      const head =
        result.status === "fallback"
          ? "The AI step failed, so I logged the whole message for someone to check:"
          : `Logged ${result.requests.length} request${result.requests.length === 1 ? "" : "s"}:`;
      return [head, ...lines].join("\n");
    }
  }
}

export function appUrl(): string {
  const url = process.env.APP_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");
  return url.replace(/\/$/, "");
}
