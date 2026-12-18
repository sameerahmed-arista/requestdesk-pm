import { NextResponse } from "next/server";
import { auth } from "@/auth";

// Every page needs a signed-in teammate. Webhooks, cron and sign-in itself
// are left out by the matcher and check their own secrets instead.
export default auth((req) => {
  if (!req.auth) {
    const url = new URL("/login", req.nextUrl.origin);
    if (req.nextUrl.pathname !== "/") url.searchParams.set("next", req.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
});

export const config = {
  matcher: ["/((?!api/auth|api/intake|api/cron|login|_next/static|_next/image|favicon.ico).*)"],
};
