import postgres from "postgres";

// Works with Supabase (use the "Transaction pooler" connection string, port 6543)
// and with any other Postgres, such as Neon.
let client: ReturnType<typeof postgres> | null = null;

function getClient() {
  if (!client) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    const isLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    client = postgres(url, {
      // Supabase's transaction pooler does not support prepared statements.
      prepare: false,
      // Serverless functions should hold only a few connections each.
      max: 3,
      idle_timeout: 20,
      onnotice: () => {},
      ssl: isLocal ? false : "require",
    });
  }
  return client;
}

/** Run a parameterised query and get rows back. Use $1, $2 ... placeholders. */
export async function query<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const rows = await getClient().unsafe(text, params as never[]);
  return Array.from(rows) as T[];
}

export async function queryOne<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

export const TIMEZONE = process.env.APP_TIMEZONE || "Asia/Kolkata";

/** Today's date (YYYY-MM-DD) in the team's time zone. */
export function todayISO(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE }).format(new Date());
}
