import "server-only";

import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { Database } from "../access/database.types";
import { authSettings } from "./settings";

export const SESSION_COOKIE = "train-e-session";
export const PASSWORD_COOKIE_AGE = 600;

type AuthCookie = { name: string; path?: string; maxAge?: number };
const sessionCookie = { name: SESSION_COOKIE };

export function isAuthCookie(name: string, storageKey = SESSION_COOKIE) {
  return name === storageKey || name.startsWith(`${storageKey}.`);
}

const authFetch: typeof fetch = (input, init) => {
  const timeout = AbortSignal.timeout(8_000);
  return fetch(input, {
    ...init,
    cache: "no-store",
    signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
  });
};

function cookieOptions(settings: NonNullable<ReturnType<typeof authSettings>>, scope: AuthCookie) {
  return {
    name: scope.name,
    path: scope.path ?? "/",
    httpOnly: true,
    sameSite: "lax" as const,
    secure: settings.secureCookies,
  };
}

export function cookieAuthClient(
  settings: NonNullable<ReturnType<typeof authSettings>>,
  methods: CookieMethodsServer,
  scope = sessionCookie,
) {
  return createServerClient<Database>(settings.url, settings.key, {
    cookies: methods,
    cookieOptions: cookieOptions(settings, scope),
    global: { fetch: authFetch },
  });
}

export function statelessAuthClient(settings: NonNullable<ReturnType<typeof authSettings>>) {
  return createClient(settings.url, settings.key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { fetch: authFetch },
  });
}

export function adminAuthClient() {
  const settings = authSettings();
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!settings || !key) return null;
  return createClient<Database>(settings.url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { fetch: authFetch },
  }).auth.admin;
}

export async function requestAuth(writable = false, scope: AuthCookie = sessionCookie) {
  const settings = authSettings();
  if (!settings) return null;
  const jar = await cookies();
  const getAll = () => jar.getAll().filter(({ name }) => isAuthCookie(name, scope.name));
  const client = cookieAuthClient(
    settings,
    {
      getAll,
      setAll(updates) {
        if (!writable) return;
        for (const { name, value, options } of updates) {
          jar.set(name, value, {
            ...options,
            maxAge: options.maxAge === 0 ? 0 : (scope.maxAge ?? options.maxAge),
          });
        }
      },
    },
    scope,
  );

  return {
    client,
    auth: client.auth,
    hasSession: getAll().length > 0,
    clear() {
      const options = cookieOptions(settings, scope);
      for (const { name } of getAll()) jar.set(name, "", { ...options, maxAge: 0 });
    },
  };
}
