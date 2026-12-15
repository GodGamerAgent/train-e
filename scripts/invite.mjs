import { createClient } from "@supabase/supabase-js";

const {
  SUPABASE_URL: providerUrl,
  SUPABASE_SECRET_KEY: key,
  TRAIN_E_COLLEGE_EMAIL_DOMAIN: collegeDomain,
} = process.env;
const email = (process.argv[2] ?? "").trim().toLowerCase();
const domain = collegeDomain?.trim().toLowerCase();

if (!providerUrl || !URL.canParse(providerUrl) || !key || !domain) {
  console.error(
    "Set SUPABASE_URL, SUPABASE_SECRET_KEY, and TRAIN_E_COLLEGE_EMAIL_DOMAIN before inviting a local account.",
  );
  process.exit(1);
}

const provider = new URL(providerUrl);
if (
  !["localhost", "127.0.0.1", "[::1]"].includes(provider.hostname) ||
  provider.origin !== providerUrl.replace(/\/$/, "")
) {
  console.error("The development invitation command requires a local Supabase URL.");
  process.exit(1);
}

if (
  process.argv.length !== 3 ||
  email.length > 254 ||
  !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
  email.split("@")[1] !== domain
) {
  console.error(`Use npm run auth:invite -- <email> with an address at ${domain}.`);
  process.exit(1);
}

const client = createClient(provider.origin, key, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});
const { error } = await client.auth.admin.inviteUserByEmail(email);
if (error) {
  console.error(
    `Invitation could not be sent (${error.code ?? "provider error"}). Check the local Auth service and use a fresh fixture address.`,
  );
  process.exit(1);
}

console.log(`Invitation for ${email} is ready in local email capture.`);
