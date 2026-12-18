import { query, queryOne, todayISO } from "@/lib/db";
import type { Priority, SiteStatus, Source, Status } from "@/lib/constants";

export type RequestRow = {
  id: number;
  title: string;
  details: string | null;
  client_id: number | null;
  client_name: string | null;
  priority: Priority;
  status: Status;
  assignee_id: number | null;
  assignee_name: string | null;
  due_date: string | null;
  requested_by: string | null;
  page_url: string | null;
  source: Source;
  source_link: string | null;
  ai_confidence: number | null;
  needs_review: boolean;
  created_by: string | null;
  created_at: string;
  original_message: string | null;
};

export type ClientRow = {
  id: number;
  name: string;
  aliases: string[];
  site_url: string | null;
  platform: string | null;
  hosting: string | null;
  account_lead: string | null;
  site_status: SiteStatus;
  last_contact: string | null;
  notes: string | null;
};

export type PortfolioRow = ClientRow & {
  open_count: number;
  overdue_count: number;
  urgent_count: number;
  review_count: number;
  next_due: string | null;
};

export type UserRow = { id: number; email: string; name: string | null };

const REQUEST_SELECT = `
  select r.id, r.title, r.details, r.client_id, c.name as client_name, r.priority, r.status,
         r.assignee_id, coalesce(u.name, u.email) as assignee_name,
         to_char(r.due_date, 'YYYY-MM-DD') as due_date,
         r.requested_by, r.page_url, r.source, r.source_link, r.ai_confidence, r.needs_review,
         r.created_by, to_char(r.created_at at time zone $1, 'YYYY-MM-DD HH24:MI') as created_at,
         m.raw_text as original_message
  from requests r
  left join clients c on c.id = r.client_id
  left join users u on u.id = r.assignee_id
  left join intake_messages m on m.id = r.message_id`;

const ORDER = `
  order by (r.status = 'Done'), r.needs_review desc,
           r.due_date asc nulls last,
           case r.priority when 'Urgent' then 0 when 'High' then 1 when 'Normal' then 2 else 3 end,
           r.created_at desc`;

export type RequestFilters = {
  show?: string; // open | all | done | overdue | week | no-owner | no-date | urgent | review | a status
  client?: string;
  owner?: string; // user id | "none" | "me"
  q?: string;
};

export async function listRequests(filters: RequestFilters, myEmail?: string): Promise<RequestRow[]> {
  const tz = process.env.APP_TIMEZONE || "Asia/Kolkata";
  const params: unknown[] = [tz];
  const where: string[] = [];
  const add = (sqlText: string, value?: unknown) => {
    if (value !== undefined) {
      params.push(value);
      where.push(sqlText.replaceAll("?", `$${params.length}`));
    } else where.push(sqlText);
  };
  const today = todayISO();
  const show = filters.show || "open";

  switch (show) {
    case "all":
      break;
    case "done":
      add(`r.status = 'Done'`);
      break;
    case "overdue":
      add(`r.status <> 'Done'`);
      add(`r.due_date < ?::date`, today);
      break;
    case "week":
      add(`r.status <> 'Done'`);
      add(`r.due_date between ?::date and ?::date + 7`, today);
      break;
    case "no-owner":
      add(`r.status <> 'Done'`);
      add(`r.assignee_id is null`);
      break;
    case "no-date":
      add(`r.status <> 'Done'`);
      add(`r.due_date is null`);
      break;
    case "urgent":
      add(`r.status <> 'Done'`);
      add(`r.priority = 'Urgent'`);
      break;
    case "review":
      add(`r.status <> 'Done'`);
      add(`r.needs_review`);
      break;
    case "open":
      add(`r.status <> 'Done'`);
      break;
    default:
      add(`r.status = ?`, show);
  }

  if (filters.client === "none") add(`r.client_id is null`);
  else if (filters.client && /^\d+$/.test(filters.client)) add(`r.client_id = ?`, Number(filters.client));

  if (filters.owner === "none") add(`r.assignee_id is null`);
  else if (filters.owner === "me" && myEmail) add(`u.email = ?`, myEmail);
  else if (filters.owner && /^\d+$/.test(filters.owner)) add(`r.assignee_id = ?`, Number(filters.owner));

  if (filters.q?.trim()) {
    add(`(r.title ilike ? or r.details ilike ? or c.name ilike ?)`, `%${filters.q.trim()}%`);
  }

  const sqlText = `${REQUEST_SELECT} ${where.length ? "where " + where.join(" and ") : ""} ${ORDER} limit 500`;
  return query<RequestRow>(sqlText, params);
}

export async function getRequest(id: number): Promise<RequestRow | null> {
  return queryOne<RequestRow>(`${REQUEST_SELECT} where r.id = $2`, [process.env.APP_TIMEZONE || "Asia/Kolkata", id]);
}

export async function requestEvents(id: number) {
  return query<{ actor: string | null; action: string; at: string }>(
    `select actor, action, to_char(created_at at time zone $2, 'DD Mon YYYY, HH24:MI') as at
     from request_events where request_id = $1 order by created_at desc limit 50`,
    [id, process.env.APP_TIMEZONE || "Asia/Kolkata"],
  );
}

export async function dashboardStats() {
  const today = todayISO();
  const row = await queryOne<Record<string, number>>(
    `select
       count(*) filter (where status <> 'Done')::int as open,
       count(*) filter (where status <> 'Done' and due_date < $1::date)::int as overdue,
       count(*) filter (where status <> 'Done' and due_date between $1::date and $1::date + 7)::int as week,
       count(*) filter (where status <> 'Done' and priority = 'Urgent')::int as urgent,
       count(*) filter (where status <> 'Done' and assignee_id is null)::int as no_owner,
       count(*) filter (where status <> 'Done' and due_date is null)::int as no_date,
       count(*) filter (where status <> 'Done' and needs_review)::int as review,
       count(*) filter (where status = 'Waiting on client')::int as waiting,
       count(*) filter (where status = 'Done' and completed_at > now() - interval '7 days')::int as done_week
     from requests`,
    [today],
  );
  return row ?? {};
}

export async function clientPortfolio(): Promise<PortfolioRow[]> {
  const today = todayISO();
  return query<PortfolioRow>(
    `select c.id, c.name, c.aliases, c.site_url, c.platform, c.hosting, c.account_lead, c.site_status,
            to_char(c.last_contact, 'YYYY-MM-DD') as last_contact, c.notes,
            count(r.id) filter (where r.status <> 'Done')::int as open_count,
            count(r.id) filter (where r.status <> 'Done' and r.due_date < $1::date)::int as overdue_count,
            count(r.id) filter (where r.status <> 'Done' and r.priority = 'Urgent')::int as urgent_count,
            count(r.id) filter (where r.status <> 'Done' and r.needs_review)::int as review_count,
            to_char(min(r.due_date) filter (where r.status <> 'Done'), 'YYYY-MM-DD') as next_due
     from clients c
     left join requests r on r.client_id = c.id
     group by c.id
     order by count(r.id) filter (where r.status <> 'Done' and r.due_date < $1::date) desc,
              count(r.id) filter (where r.status <> 'Done') desc,
              c.name`,
    [today],
  );
}

export async function listClients(): Promise<ClientRow[]> {
  return query<ClientRow>(
    `select id, name, aliases, site_url, platform, hosting, account_lead, site_status,
            to_char(last_contact, 'YYYY-MM-DD') as last_contact, notes
     from clients order by name`,
  );
}

export async function listUsers(): Promise<UserRow[]> {
  return query<UserRow>(`select id, email, name from users order by coalesce(name, email)`);
}

export async function unloggedMessages() {
  return query<{ id: number; source: Source; sender: string | null; raw_text: string | null; outcome: string; error: string | null; at: string }>(
    `select id, source, sender, raw_text, outcome, error,
            to_char(received_at at time zone $1, 'DD Mon, HH24:MI') as at
     from intake_messages
     where outcome in ('no_request', 'failed') and received_at > now() - interval '14 days'
     order by received_at desc limit 30`,
    [process.env.APP_TIMEZONE || "Asia/Kolkata"],
  );
}
