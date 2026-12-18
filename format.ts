import { todayISO } from "@/lib/db";

/** "2026-12-21" → "21 Dec" (adds the year when it isn't this year). */
export function shortDate(iso: string | null): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const sameYear = y === Number(todayISO().slice(0, 4));
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  }).format(date);
}

export type DueState = "overdue" | "soon" | "later" | "none";

export function dueState(iso: string | null, done = false): DueState {
  if (!iso || done) return "none";
  const today = todayISO();
  if (iso < today) return "overdue";
  const t = new Date(today + "T00:00:00Z").getTime();
  const days = (new Date(iso + "T00:00:00Z").getTime() - t) / 86_400_000;
  return days <= 2 ? "soon" : "later";
}

export function daysSince(iso: string | null): number | null {
  if (!iso) return null;
  const t = new Date(todayISO() + "T00:00:00Z").getTime();
  return Math.round((t - new Date(iso + "T00:00:00Z").getTime()) / 86_400_000);
}
