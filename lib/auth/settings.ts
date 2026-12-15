import "server-only";

function validOrigin(value: string | undefined) {
  if (!value || !URL.canParse(value)) return null;
  const url = new URL(value);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.origin !== value.replace(/\/$/, "")) return null;
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) return null;
  return url;
}

export function authSettings() {
  const provider = validOrigin(process.env.SUPABASE_URL);
  const site = validOrigin(process.env.TRAIN_E_SITE_URL);
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!provider || !site || !key) return null;
  return { url: provider.origin, key, secureCookies: site.protocol === "https:" };
}
