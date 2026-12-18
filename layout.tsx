import type { Metadata } from "next";
import Link from "next/link";
import { auth } from "@/auth";
import { signOutAction } from "@/app/actions";
import { queryOne } from "@/lib/db";
import "./globals.css";

export const metadata: Metadata = {
  title: "Request Desk",
  description: "Client change requests and site portfolio, captured by AI from Slack, Gmail, Google Chat and WhatsApp.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  const reviewCount = session?.user
    ? (await queryOne<{ n: number }>(`select count(*)::int as n from requests where needs_review and status <> 'Done'`))?.n ?? 0
    : 0;

  return (
    <html lang="en">
      <body>
        {session?.user && (
          <header className="topbar">
            <Link href="/" className="brand">
              Request Desk
            </Link>
            <nav className="nav">
              <Link href="/">Dashboard</Link>
              <Link href="/requests">Requests</Link>
              <Link href="/review">
                Review{reviewCount > 0 && <span className="count">{reviewCount}</span>}
              </Link>
              <Link href="/clients">Clients</Link>
              <Link href="/capture" className="button primary small">
                + Capture
              </Link>
            </nav>
            <form action={signOutAction} className="user">
              <span className="muted">{session.user.name ?? session.user.email}</span>
              <button type="submit" className="link-button">
                Sign out
              </button>
            </form>
          </header>
        )}
        <main className="main">{children}</main>
      </body>
    </html>
  );
}
