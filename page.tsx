import Link from "next/link";
import { Pill } from "@/components/Pill";
import { SOURCE_LABELS } from "@/lib/constants";
import { daysSince, dueState, shortDate } from "@/lib/format";
import { clientPortfolio, dashboardStats, unloggedMessages } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const [stats, clients, skipped] = await Promise.all([dashboardStats(), clientPortfolio(), unloggedMessages()]);

  const cards: { label: string; value: number; href: string; tone?: string; hint: string }[] = [
    { label: "Open requests", value: stats.open ?? 0, href: "/requests", hint: "Everything not done yet" },
    { label: "Overdue", value: stats.overdue ?? 0, href: "/requests?show=overdue", tone: "red", hint: "Past their due date" },
    { label: "Due in 7 days", value: stats.week ?? 0, href: "/requests?show=week", hint: "Coming up this week" },
    { label: "Urgent", value: stats.urgent ?? 0, href: "/requests?show=urgent", tone: "orange", hint: "Open and marked urgent" },
    { label: "Needs review", value: stats.review ?? 0, href: "/review", tone: "purple", hint: "AI wasn't sure, check these" },
    { label: "No owner yet", value: stats.no_owner ?? 0, href: "/requests?show=no-owner", tone: "yellow", hint: "Nobody assigned" },
    { label: "No due date", value: stats.no_date ?? 0, href: "/requests?show=no-date", tone: "yellow", hint: "Easy to forget" },
    { label: "Waiting on client", value: stats.waiting ?? 0, href: "/requests?show=Waiting%20on%20client", hint: "Ball is in their court" },
  ];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Dashboard</h1>
          <p className="muted">{stats.done_week ?? 0} requests completed in the last 7 days.</p>
        </div>
        <Link href="/capture" className="button primary">
          + Capture a request
        </Link>
      </div>

      <section className="stats">
        {cards.map((c) => (
          <Link key={c.label} href={c.href} className={`stat ${c.value > 0 && c.tone ? `tone-${c.tone}` : ""}`}>
            <span className="stat-label">{c.label}</span>
            <span className="stat-value">{c.value}</span>
            <span className="stat-hint">{c.hint}</span>
          </Link>
        ))}
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Client portfolio</h2>
          <Link href="/clients" className="muted">
            Manage clients →
          </Link>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Client</th>
                <th className="num">Open</th>
                <th className="num">Overdue</th>
                <th className="num">Urgent</th>
                <th>Next due</th>
                <th>Site</th>
                <th>Platform</th>
                <th>Lead</th>
                <th>Last contact</th>
              </tr>
            </thead>
            <tbody>
              {clients.map((c) => {
                const since = daysSince(c.last_contact);
                return (
                  <tr key={c.id}>
                    <td>
                      <Link href={`/requests?client=${c.id}`} className="strong">
                        {c.name}
                      </Link>
                      {c.review_count > 0 && <span className="pill review">{c.review_count} to review</span>}
                    </td>
                    <td className="num">{c.open_count || <span className="muted">0</span>}</td>
                    <td className="num">{c.overdue_count > 0 ? <span className="badge red">{c.overdue_count}</span> : <span className="muted">0</span>}</td>
                    <td className="num">{c.urgent_count > 0 ? <span className="badge orange">{c.urgent_count}</span> : <span className="muted">0</span>}</td>
                    <td className={`due due-${dueState(c.next_due)}`}>{shortDate(c.next_due)}</td>
                    <td>
                      <Pill value={c.site_status} kind="site" />
                    </td>
                    <td className="muted">{c.platform}</td>
                    <td>{c.account_lead}</td>
                    <td className={since !== null && since > 14 ? "stale" : ""}>
                      {c.last_contact ? `${shortDate(c.last_contact)} (${since}d)` : <span className="muted">Not logged</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {skipped.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h2>Messages the AI didn't log</h2>
            <span className="muted">Last 14 days. Check nothing slipped through.</span>
          </div>
          <ul className="skipped">
            {skipped.map((m) => (
              <li key={m.id}>
                <span className={`pill ${m.outcome === "failed" ? "status-on-hold" : "status-new"}`}>
                  {m.outcome === "failed" ? "AI failed" : "No request found"}
                </span>
                <span className="muted">
                  {SOURCE_LABELS[m.source]} · {m.at}
                  {m.sender ? ` · ${m.sender}` : ""}
                </span>
                <p className="clip">{(m.raw_text || "(screenshot only)").slice(0, 240)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
