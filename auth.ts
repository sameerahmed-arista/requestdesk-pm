import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { query } from "@/lib/db";

function isAllowed(email: string | null | undefined): boolean {
  if (!email) return false;
  const address = email.toLowerCase();
  const domain = (process.env.ALLOWED_EMAIL_DOMAIN || "").trim().toLowerCase();
  const emails = (process.env.ALLOWED_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (!domain && emails.length === 0) return false; // locked until you set one
  return (domain !== "" && address.endsWith(`@${domain}`)) || emails.includes(address);
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google],
  pages: { signIn: "/login", error: "/login" },
  session: { strategy: "jwt" },
  callbacks: {
    async signIn({ user, profile }) {
      const email = profile?.email ?? user.email;
      if (!isAllowed(email) || profile?.email_verified === false) return false;
      // Everyone who signs in becomes someone requests can be assigned to.
      await query(
        `insert into users (email, name, image) values ($1, $2, $3)
         on conflict (email) do update set name = excluded.name, image = excluded.image`,
        [email!.toLowerCase(), user.name ?? null, user.image ?? null],
      );
      return true;
    },
  },
});

/** The signed-in person's email, or throws. Use in server actions. */
export async function requireUser(): Promise<{ email: string; name: string }> {
  const session = await auth();
  const email = session?.user?.email;
  if (!email) throw new Error("Not signed in");
  return { email: email.toLowerCase(), name: session.user?.name || email };
}
