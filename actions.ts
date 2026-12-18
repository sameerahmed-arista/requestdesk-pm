"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser, signIn, signOut } from "@/auth";
import type { ImageInput } from "@/lib/ai";
import { PRIORITIES, SITE_STATUSES, SOURCES, STATUSES, type Source } from "@/lib/constants";
import { query, queryOne } from "@/lib/db";
import { ingestMessage, type IngestResult } from "@/lib/intake";

// ---------- sign in / out ----------

export async function signInWithGoogle(formData: FormData) {
  const next = String(formData.get("next") || "/");
  await signIn("google", { redirectTo: next.startsWith("/") ? next : "/" });
}

export async function signOutAction() {
  await signOut({ redirectTo: "/login" });
}

// ---------- helpers ----------

function text(formData: FormData, key: string): string | null {
  const v = formData.get(key);
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
}

function idOrNull(value: string | null): number | null {
  return value && /^\d+$/.test(value) ? Number(value) : null;
}

function refreshAll() {
  revalidatePath("/", "layout");
}

// ---------- requests ----------

/**
 * Updates whichever request fields the form sends. Used by the full edit form,
 * the inline selects on the list, and the Review inbox.
 */
export async function updateRequest(formData: FormData) {
  const user = await requireUser();
  const id = idOrNull(text(formData, "id"));
  if (!id) throw new Error("Missing request id");

  const current = await queryOne<Record<string, unknown>>(
    `select r.*, to_char(r.due_date, 'YYYY-MM-DD') as due, c.name as client_name, coalesce(u.name, u.email) as owner_name
     from requests r left join clients c on c.id = r.client_id left join users u on u.id = r.assignee_id
     where r.id = $1`,
    [id],
  );
  if (!current) throw new Error("Request not found");

  const sets: string[] = [];
  const params: unknown[] = [id];
  const events: string[] = [];
  const set = (column: string, value: unknown) => {
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  };

  if (formData.has("title")) {
    const v = text(formData, "title");
    if (v && v !== current.title) set("title", v);
  }
  if (formData.has("details")) {
    const v = text(formData, "details");
    if (v !== current.details) set("details", v);
  }
  if (formData.has("status")) {
    const v = text(formData, "status");
    if (v && STATUSES.includes(v as never) && v !== current.status) {
      set("status", v);
      set("completed_at", v === "Done" ? new Date().toISOString() : null);
      events.push(`Status: ${current.status} → ${v}`);
    }
  }
  if (formData.has("priority")) {
    const v = text(formData, "priority");
    if (v && PRIORITIES.includes(v as never) && v !== current.priority) {
      set("priority", v);
      events.push(`Priority: ${current.priority} → ${v}`);
    }
  }
  if (formData.has("assignee_id")) {
    const v = idOrNull(text(formData, "assignee_id"));
    if (v !== current.assignee_id) {
      set("assignee_id", v);
      const name = v ? (await queryOne<{ n: string }>(`select coalesce(name, email) as n from users where id = $1`, [v]))?.n : null;
      events.push(name ? `Assigned to ${name}` : "Owner removed");
    }
  }
  if (formData.has("client_id")) {
    const v = idOrNull(text(formData, "client_id"));
    if (v !== current.client_id) {
      set("client_id", v);
      const name = v ? (await queryOne<{ n: string }>(`select name as n from clients where id = $1`, [v]))?.n : null;
      events.push(name ? `Client set to ${name}` : "Client removed");
    }
  }
  if (formData.has("due_date")) {
    const v = text(formData, "due_date");
    const valid = v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
    if (valid !== current.due) {
      set("due_date", valid);
      events.push(valid ? `Due date set to ${valid}` : "Due date removed");
    }
  }
  if (formData.has("requested_by")) {
    const v = text(formData, "requested_by");
    if (v !== current.requested_by) set("requested_by", v);
  }
  if (formData.has("page_url")) {
    const v = text(formData, "page_url");
    if (v !== current.page_url) set("page_url", v);
  }
  if (formData.get("approve") === "1" && current.needs_review) {
    set("needs_review", false);
    events.push("Reviewed and approved");
  }

  if (sets.length) {
    await query(`update requests set ${sets.join(", ")}, updated_at = now() where id = $1`, params);
    for (const action of events.length ? events : ["Details edited"]) {
      await query(`insert into request_events (request_id, actor, action) values ($1, $2, $3)`, [id, user.name, action]);
    }
  }
  refreshAll();
}

export async function deleteRequest(formData: FormData) {
  await requireUser();
  const id = idOrNull(text(formData, "id"));
  if (id) await query(`delete from requests where id = $1`, [id]);
  refreshAll();
  redirect("/requests");
}

export async function addRequestByHand(formData: FormData) {
  const user = await requireUser();
  const title = text(formData, "title");
  if (!title) return;
  const priority = text(formData, "priority");
  const due = text(formData, "due_date");
  const row = await queryOne<{ id: number }>(
    `insert into requests (title, details, client_id, priority, due_date, assignee_id, requested_by, page_url, source, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, 'manual', $9) returning id`,
    [
      title,
      text(formData, "details"),
      idOrNull(text(formData, "client_id")),
      priority && PRIORITIES.includes(priority as never) ? priority : "Normal",
      due && /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null,
      idOrNull(text(formData, "assignee_id")),
      text(formData, "requested_by"),
      text(formData, "page_url"),
      user.email,
    ],
  );
  if (row) {
    await query(`insert into request_events (request_id, actor, action) values ($1, $2, 'Added by hand')`, [row.id, user.name]);
  }
  refreshAll();
  redirect(row ? `/requests/${row.id}` : "/requests");
}

// ---------- AI capture (paste text or screenshots) ----------

export type CaptureState = { result?: IngestResult; error?: string; at?: number };

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

export async function captureMessage(_prev: CaptureState, formData: FormData): Promise<CaptureState> {
  const user = await requireUser();
  const message = text(formData, "message") ?? "";
  const channel = text(formData, "channel") as Source | null;

  const images: ImageInput[] = [];
  for (const entry of formData.getAll("screenshots")) {
    if (!(entry instanceof File) || entry.size === 0) continue;
    const type = IMAGE_TYPES.find((t) => t === entry.type);
    if (!type) return { error: `${entry.name} is not a PNG, JPEG, GIF or WebP image.`, at: Date.now() };
    if (entry.size > 5_000_000) return { error: `${entry.name} is over 5 MB.`, at: Date.now() };
    if (images.length >= 5) break;
    images.push({ mediaType: type, base64: Buffer.from(await entry.arrayBuffer()).toString("base64") });
  }

  if (!message && images.length === 0) {
    return { error: "Paste a message or add a screenshot first.", at: Date.now() };
  }

  // The dropdown says where the message came from. Default: pasted text or screenshot.
  const source: Source =
    channel && SOURCES.includes(channel) && channel !== "manual" ? channel : images.length ? "screenshot" : "paste";

  try {
    const result = await ingestMessage({
      source,
      sender: text(formData, "sender"),
      text: message,
      images,
      createdBy: user.email,
      clientId: idOrNull(text(formData, "client_id")),
    });
    refreshAll();
    return { result, at: Date.now() };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Something went wrong", at: Date.now() };
  }
}

// ---------- clients ----------

export async function saveClient(formData: FormData) {
  await requireUser();
  const id = idOrNull(text(formData, "id"));
  const name = text(formData, "name");
  if (!name) return;
  const status = text(formData, "site_status");
  const lastContact = text(formData, "last_contact");
  const values = [
    name,
    (text(formData, "aliases") ?? "")
      .split(",")
      .map((a) => a.trim())
      .filter(Boolean),
    text(formData, "site_url"),
    text(formData, "platform"),
    text(formData, "hosting"),
    text(formData, "account_lead"),
    status && SITE_STATUSES.includes(status as never) ? status : "Live (maintenance)",
    lastContact && /^\d{4}-\d{2}-\d{2}$/.test(lastContact) ? lastContact : null,
    text(formData, "notes"),
  ];
  if (id) {
    await query(
      `update clients set name = $2, aliases = $3, site_url = $4, platform = $5, hosting = $6,
              account_lead = $7, site_status = $8, last_contact = $9, notes = $10
       where id = $1`,
      [id, ...values],
    );
  } else {
    await query(
      `insert into clients (name, aliases, site_url, platform, hosting, account_lead, site_status, last_contact, notes)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) on conflict (name) do nothing`,
      values,
    );
  }
  refreshAll();
}

export async function logClientContact(formData: FormData) {
  await requireUser();
  const id = idOrNull(text(formData, "id"));
  if (id) {
    await query(`update clients set last_contact = (now() at time zone $2)::date where id = $1`, [
      id,
      process.env.APP_TIMEZONE || "Asia/Kolkata",
    ]);
  }
  refreshAll();
}
