import Anthropic from "@anthropic-ai/sdk";
import { PRIORITIES, type Priority } from "@/lib/constants";
import { TIMEZONE } from "@/lib/db";

export type ClientRef = { id: number; name: string; aliases: string[]; site_url: string | null };

export type ImageInput = {
  mediaType: "image/png" | "image/jpeg" | "image/gif" | "image/webp";
  base64: string;
};

export type ExtractedRequest = {
  title: string;
  details: string;
  client_name: string | null;
  priority: Priority;
  due_date: string | null;
  requested_by: string | null;
  page_url: string | null;
  confidence: number;
};

const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
const UNKNOWN = "Unknown";

let anthropic: Anthropic | null = null;
function getAnthropic() {
  if (!anthropic) anthropic = new Anthropic(); // reads ANTHROPIC_API_KEY
  return anthropic;
}

function systemPrompt(clients: ClientRef[], receivedAt: Date): string {
  const received = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIMEZONE,
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(receivedAt);

  const clientLines = clients
    .map((c) => {
      const extra = [...c.aliases, c.site_url].filter(Boolean).join(", ");
      return `- ${c.name}${extra ? ` (also: ${extra})` : ""}`;
    })
    .join("\n");

  return `You help the project manager of a web agency that builds and maintains client websites.
You read one incoming message (from Slack, Gmail, Google Chat, WhatsApp, a screenshot or a pasted note) and log every change request it contains by calling the log_requests tool.

The message was received on ${received} (${TIMEZONE} time). Resolve relative dates such as "tomorrow", "by Friday" or "end of week" against that moment and give them as YYYY-MM-DD.

Clients of the agency:
${clientLines}

Rules:
- A change request is anything someone wants done to a website or project: content or copy changes, design tweaks, bugs, new pages, SEO or tracking fixes, plugin or app changes, launches, reviews.
- Split a message that asks for several separate things into separate requests. Keep closely related small edits on the same page together as one request.
- Greetings, thanks, status updates and questions that ask for nothing to be done are not requests. If there are none, call the tool with an empty list.
- title: short and action-led, under 90 characters, e.g. "Replace homepage hero image with new team photo".
- details: everything the person doing the work needs from the message: exact wording to use, colours, sizes, links, device or browser where a bug shows. Do not invent anything.
- client_name: one of the client names above, matched by name, alias, domain or context. Use "${UNKNOWN}" if you cannot tell.
- priority: Urgent only when the site is down, broken for customers, or the sender says it is urgent or needed today. High when there is a near deadline or clear pressure. Low when the sender says there is no rush. Otherwise Normal.
- due_date: only when the message gives or clearly implies a deadline. Otherwise null.
- requested_by: the person asking, if their name is visible.
- page_url: the page or URL the change is on, if given.
- confidence: 0 to 1, how sure you are that this is a real request and that the client is right.`;
}

const tool: Anthropic.Tool = {
  name: "log_requests",
  description: "Log the change requests found in the message. Pass an empty list if there are none.",
  input_schema: {
    type: "object",
    properties: {
      requests: {
        type: "array",
        items: {
          type: "object",
          properties: {
            title: { type: "string" },
            details: { type: "string" },
            client_name: { type: "string" },
            priority: { type: "string", enum: [...PRIORITIES] },
            due_date: { type: ["string", "null"], description: "YYYY-MM-DD or null" },
            requested_by: { type: ["string", "null"] },
            page_url: { type: ["string", "null"] },
            confidence: { type: "number", minimum: 0, maximum: 1 },
          },
          required: ["title", "details", "client_name", "priority", "due_date", "requested_by", "page_url", "confidence"],
        },
      },
    },
    required: ["requests"],
  },
};

export async function extractRequests(input: {
  text?: string;
  images?: ImageInput[];
  sourceLabel: string;
  sender?: string | null;
  receivedAt: Date;
  clients: ClientRef[];
}): Promise<ExtractedRequest[]> {
  const content: Anthropic.ContentBlockParam[] = [];
  for (const image of input.images ?? []) {
    content.push({ type: "image", source: { type: "base64", media_type: image.mediaType, data: image.base64 } });
  }
  const header = [`Source: ${input.sourceLabel}`, input.sender ? `From: ${input.sender}` : null]
    .filter(Boolean)
    .join("\n");
  content.push({
    type: "text",
    text: `${header}\n\nMessage:\n${input.text?.trim() || "(see the attached screenshot)"}`,
  });

  const response = await getAnthropic().messages.create({
    model: MODEL,
    max_tokens: 4000,
    system: systemPrompt(input.clients, input.receivedAt),
    tools: [tool],
    tool_choice: { type: "tool", name: tool.name },
    messages: [{ role: "user", content }],
  });

  const call = response.content.find((block) => block.type === "tool_use");
  if (!call || call.type !== "tool_use") throw new Error("The AI did not return any requests");
  const raw = (call.input as { requests?: unknown[] }).requests ?? [];
  return raw.map(clean).filter((r): r is ExtractedRequest => r !== null);
}

function clean(value: unknown): ExtractedRequest | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const title = str(r.title);
  if (!title) return null;
  const priority = PRIORITIES.includes(r.priority as Priority) ? (r.priority as Priority) : "Normal";
  const due = str(r.due_date);
  const client = str(r.client_name);
  const confidence = typeof r.confidence === "number" ? Math.min(1, Math.max(0, r.confidence)) : 0.5;
  return {
    title: title.slice(0, 200),
    details: str(r.details) ?? "",
    client_name: client && client !== UNKNOWN ? client : null,
    priority,
    due_date: due && /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null,
    requested_by: str(r.requested_by),
    page_url: str(r.page_url),
    confidence,
  };
}
