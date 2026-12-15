import { type NextRequest, NextResponse } from "next/server";
import { cookieAuthClient, isAuthCookie } from "./lib/auth/client";
import { authSettings } from "./lib/auth/settings";

export async function proxy(request: NextRequest) {
  const settings = authSettings();
  if (!settings || !request.cookies.getAll().some(({ name }) => isAuthCookie(name))) {
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });
  const cacheHeaders = new Headers();
  const client = cookieAuthClient(settings, {
    getAll: () => request.cookies.getAll().filter(({ name }) => isAuthCookie(name)),
    setAll(updates, headers) {
      for (const { name, value } of updates) request.cookies.set(name, value);
      const refreshed = NextResponse.next({ request });
      for (const cookie of response.cookies.getAll()) refreshed.cookies.set(cookie);
      for (const { name, value, options } of updates) refreshed.cookies.set(name, value, options);
      for (const [name, value] of Object.entries(headers)) cacheHeaders.set(name, value);
      for (const [name, value] of cacheHeaders) refreshed.headers.set(name, value);
      response = refreshed;
    },
  });

  await client.auth.getClaims();
  return response;
}

export const config = {
  matcher: ["/account/:path*", "/admin/:path*", "/courses/:path*", "/instructor/:path*"],
};
