import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

const provider = process.env.SUPABASE_URL;
const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
const site = process.env.TRAIN_E_SITE_URL ?? "http://localhost:3000";
const mailpit = "http://127.0.0.1:54324";
const firstPassword = "Train-e-FirstPassword24!";
const newPassword = "Train-e-NewPassword36!";
const emailResponse =
  "If an account exists for that email, a password reset link will arrive shortly.";
const invalidMessage = "This link is invalid, expired, or already used.";

test("auth fields give custom empty errors and update format feedback while typing", async ({
  page,
}) => {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const email = page.getByLabel("Email address");
  const password = page.getByLabel("Password", { exact: true });
  await expect(email).toBeFocused();
  await expect(email).toHaveAccessibleDescription("Enter your email address.");
  await expect(password).toHaveAccessibleDescription("Enter your password.");
  await email.fill("student@-example");
  await expect(email).toHaveAccessibleDescription(
    "Enter an email address like student@example.org.",
  );
  await email.fill("student@example.org");
  await expect(email).toHaveAccessibleDescription("Email format looks good.");
  await expect(email).not.toHaveAttribute("aria-invalid", "true");
  const currentRules = page.getByRole("region", {
    name: "Password requirements",
    exact: true,
  });
  await expect(currentRules).toBeVisible();
  await password.fill("Existing Password 24!");
  await expect(
    currentRules.getByText(/No spaces or \| characters/),
  ).toContainText("(not met)");
  const toggle = page.getByRole("button", { name: "Show password" });
  await expect(toggle).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await toggle.hover();
  await expect(toggle).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await toggle.click();
  await expect(password).toHaveAttribute("type", "text");
  const eye = page
    .getByRole("button", { name: "Hide password" })
    .locator("svg");
  await expect(eye).toHaveAttribute("data-visible", "true");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(eye.locator(".password-eye-slash")).toHaveCSS(
    "transition-duration",
    "0s",
  );
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(password).toHaveAttribute("type", "password");

  await page.goto("/forgot-password");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByLabel("Email address")).toHaveAccessibleDescription(
    "Enter your email address.",
  );

  await page.goto(`/auth/reset-password#token_hash=${"A".repeat(64)}`);
  await page.getByRole("button", { name: "Save password" }).click();
  const newField = page.getByLabel("New password", { exact: true });
  const confirm = page.getByLabel("Confirm password", { exact: true });
  const newRules = page.getByRole("region", {
    name: "New password requirements",
  });
  const confirmRules = page.getByRole("region", {
    name: "Confirm password requirements",
  });
  await expect(newRules).toBeVisible();
  await expect(confirmRules).toBeVisible();
  await expect(newField).toBeFocused();
  await expect(newField).toHaveAccessibleDescription(/Enter a new password/);
  await expect(confirm).toHaveAccessibleDescription(
    "Confirm your new password.",
  );
  await newField.fill("TrainE Invalid|24!");
  await expect(
    newRules
      .getByRole("listitem")
      .filter({ hasText: "No spaces or | characters" }),
  ).toContainText("(not met)");
  await newField.fill("TrainE-ValidPassword24!");
  await confirm.fill("TrainE-WrongPassword24!");
  await expect(confirm).toHaveAccessibleDescription(
    "Enter the same password in both fields.",
  );
  await confirm.fill("TrainE-ValidPassword24!");
  await expect(
    confirmRules.getByRole("listitem").filter({ hasText: "Passwords match" }),
  ).toContainText("(met)");
  await expect(confirm).not.toHaveAttribute("aria-invalid", "true");
});

function fixtureEmail(prefix: string) {
  return `${prefix}-${randomUUID().slice(0, 12)}@example.org`;
}

async function checkLocalSetup() {
  if (
    !provider ||
    !publishableKey ||
    !["localhost", "127.0.0.1", "[::1]"].includes(new URL(provider).hostname)
  ) {
    throw new Error(
      "Configure a local Supabase provider in .env.local before running the auth tests.",
    );
  }
  const response = await fetch(`${mailpit}/api/v1/messages`, {
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok)
    throw new Error("Start the local Mailpit service with npm run auth:start.");
  return { provider, publishableKey };
}

async function emailLink(email: string, expectedPath: string) {
  const search = new URL("/api/v1/search", mailpit);
  search.searchParams.set("query", `to:${email}`);
  let link: string | undefined;
  await expect
    .poll(
      async () => {
        const response = await fetch(search);
        if (!response.ok) return false;
        const { messages } = (await response.json()) as {
          messages?: { ID: string }[];
        };
        for (const message of messages ?? []) {
          const detail = await fetch(`${mailpit}/api/v1/message/${message.ID}`);
          if (!detail.ok) continue;
          const { HTML } = (await detail.json()) as { HTML: string };
          const href = HTML.match(/href="([^"]+)"/)?.[1];
          if (href && new URL(href).pathname === expectedPath) {
            link = href;
            return true;
          }
        }
        return false;
      },
      {
        timeout: 12_000,
        message: "Mailpit should capture the expected authentication email",
      },
    )
    .toBe(true);
  if (!link)
    throw new Error("Mailpit message did not contain a password link.");
  const url = new URL(link);
  expect(url.origin).toBe(new URL(site).origin);
  expect(url.search).toBe("");
  expect(url.hash.startsWith("#token_hash=")).toBe(true);
  return url.href;
}

async function usePasswordForm(
  page: Page,
  password: string,
  confirmation = password,
) {
  await page.getByLabel("New password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password", { exact: true }).fill(confirmation);
  await page.getByRole("button", { name: "Save password" }).click();
}

async function enterCredentials(page: Page, email: string, password: string) {
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test("a visitor cannot sign up or open the protected account page", async ({
  page,
}) => {
  const config = await checkLocalSetup();
  const client = createClient(config.provider, config.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error, data } = await client.auth.signUp({
    email: fixtureEmail("uninvited"),
    password: firstPassword,
  });
  expect(error?.code).toBe("signup_disabled");
  expect(data.user).toBeNull();
  expect((await page.goto("/signup"))?.status()).toBe(404);
  await page.goto("/account");
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/auth/reset-password");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    invalidMessage,
  );
});

test("a real invitation and recovery email each allow one password change", async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  await checkLocalSetup();
  const email = fixtureEmail("student");
  execFileSync(process.execPath, ["scripts/invite.mjs", email], {
    stdio: "pipe",
    timeout: 15_000,
  });
  const invitation = await emailLink(email, "/auth/set-password");

  const scanned = await page.request.get(new URL(invitation).pathname);
  expect(scanned.ok()).toBe(true);
  await page.goto(invitation);
  await usePasswordForm(page, firstPassword, newPassword);
  await expect(
    page.getByLabel("Confirm password", { exact: true }),
  ).toHaveAccessibleDescription("Enter the same password in both fields.");
  await expect(page.getByLabel("New password", { exact: true })).toHaveValue(
    firstPassword,
  );
  await usePasswordForm(page, firstPassword);
  await expect(page.getByRole("status")).toHaveText(
    "Your password is set. You can sign in now.",
  );

  await enterCredentials(page, email, firstPassword);
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  expect(
    (await context.cookies()).filter((cookie) =>
      cookie.name.startsWith("train-e-session"),
    ),
  ).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ httpOnly: true, sameSite: "Lax" }),
    ]),
  );
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Your account" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("status")).toHaveText("You signed out.");
  await page.goto("/account");
  await expect(page).toHaveURL(/\/sign-in$/);

  await page.goto(invitation);
  await usePasswordForm(page, newPassword);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    invalidMessage,
  );

  await page.goto("/forgot-password");
  await page.getByLabel("Email address").fill(fixtureEmail("missing"));
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toHaveText(emailResponse);
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toHaveText(emailResponse);
  const reset = await emailLink(email, "/auth/reset-password");

  await page.goto(reset);
  await usePasswordForm(page, firstPassword);
  await expect(
    page.getByLabel("New password", { exact: true }),
  ).toHaveAccessibleDescription(
    /Choose a password different from your current one\./,
  );
  const grant = (await context.cookies()).find((cookie) =>
    cookie.name.startsWith("train-e-password-"),
  );
  expect(grant).toMatchObject({ httpOnly: true, path: "/auth/reset-password" });
  await page.goto("/account");
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto(reset);
  await usePasswordForm(page, newPassword);
  await expect(page.getByRole("status")).toHaveText(
    "Your password was reset. Sign in with your new password.",
  );
  expect(
    (await context.cookies()).some((cookie) =>
      cookie.name.startsWith("train-e-password-"),
    ),
  ).toBe(false);

  await page.goto(reset);
  await usePasswordForm(page, firstPassword);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    invalidMessage,
  );
  await page.getByRole("link", { name: "Back to sign in" }).click();
  await enterCredentials(page, email, firstPassword);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "The email or password is incorrect.",
  );
  await enterCredentials(page, email, newPassword);
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByText(email, { exact: true })).toBeVisible();
});

test("an unredeemed invitation is rejected after its expiry", async ({
  page,
}) => {
  await checkLocalSetup();
  const email = fixtureEmail("expiry");
  execFileSync(process.execPath, ["scripts/invite.mjs", email], {
    stdio: "pipe",
    timeout: 15_000,
  });
  const invite = await emailLink(email, "/auth/set-password");
  // Backdate only the just-created fixture on the local stack.
  const sql = `with fixture as (
    update auth.users set confirmation_sent_at = now() - interval '2 hours'
    where email = '${email}' and email_confirmed_at is null returning id
  ), aged_tokens as (
    update auth.one_time_tokens set created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour'
    where user_id in (select id from fixture) and token_type = 'confirmation_token' returning id
  ) select count(*)::int as fixture_count from fixture`;
  const aged = execFileSync(
    "supabase",
    ["db", "query", "--output-format", "json", sql],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 15_000,
    },
  );
  expect(JSON.parse(aged).rows).toEqual([{ fixture_count: 1 }]);
  await page.goto(invite);
  await usePasswordForm(page, firstPassword);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    invalidMessage,
  );
  await page.goto("/account");
  await expect(page).toHaveURL(/\/sign-in$/);
});

for (const viewport of [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
  { width: 667, height: 375 },
]) {
  test(`authentication forms fit at ${viewport.width} × ${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const fakeLink = "A".repeat(64);
    for (const path of [
      "/sign-in",
      "/forgot-password",
      `/auth/set-password#token_hash=${fakeLink}`,
      `/auth/reset-password#token_hash=${fakeLink}`,
    ]) {
      await page.goto(path);
      const form = page.locator("form");
      await expect(form).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBe(viewport.width);
      await page.keyboard.press("Tab");
      await expect(
        page.getByRole("link", { name: "Skip to content" }),
      ).toBeFocused();
      await page.keyboard.press("Enter");
      await page.keyboard.press("Tab");
      await expect(
        form.locator("input:not([type=hidden])").first(),
      ).toBeFocused();
      await expect(form.locator("input:not([type=hidden])").first()).toHaveCSS(
        "outline-color",
        "rgb(134, 187, 255)",
      );
    }
  });
}
