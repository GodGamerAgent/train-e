"use server";

import { createHash } from "node:crypto";
import type { AuthError } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { PASSWORD_COOKIE_AGE, requestAuth, statelessAuthClient } from "./client";
import {
  type FormResult,
  emailError,
  formValue,
  newPasswordErrors,
  type PasswordLink,
  passwordPaths,
  signInPasswordError,
  validTokenHash,
} from "./forms";
import { authSettings } from "./settings";

const unavailable: FormResult = {
  kind: "error",
  message: "Sign-in services are temporarily unavailable. Try again in a moment.",
};
const invalidLink: FormResult = { kind: "invalid-link" };

export async function signIn(_previous: FormResult, form: FormData): Promise<FormResult> {
  const email = formValue(form, "email").trim();
  const password = formValue(form, "password");
  const fields = {
    email: emailError(email),
    password: signInPasswordError(password),
  };
  if (fields.email || fields.password) return { kind: "error", fields };
  const session = await requestAuth(true);
  if (!session) return unavailable;

  const { data, error } = await session.auth.signInWithPassword({
    email,
    password,
  });
  if (error) {
    if (isUnavailable(error)) return unavailable;
    if (error.status === 429)
      return {
        kind: "error",
        message: "Too many attempts. Wait a moment and try again.",
      };
    return { kind: "error", message: "The email or password is incorrect." };
  }
  const { data: roles } = await session.client
    .from("member_roles")
    .select("role")
    .eq("member_id", data.user.id);
  const learningRole = roles?.some(({ role }) => role === "student" || role === "instructor");
  redirect(learningRole && !roles?.some(({ role }) => role === "admin") ? "/courses" : "/account");
}

export async function signOut() {
  const session = await requestAuth(true);
  if (session?.hasSession) {
    try {
      await session.auth.signOut({ scope: "local" });
    } finally {
      session.clear();
    }
  }
  redirect("/sign-in?notice=signed-out");
}

export async function requestPasswordReset(
  _previous: FormResult,
  form: FormData,
): Promise<FormResult> {
  const email = formValue(form, "email").trim();
  const error = emailError(email);
  if (error) return { kind: "error", fields: { email: error } };
  const settings = authSettings();
  if (!settings) return unavailable;

  await statelessAuthClient(settings).auth.resetPasswordForEmail(email);
  return {
    kind: "success",
    message: "If an account exists for that email, a password reset link will arrive shortly.",
  };
}

export async function replacePassword(
  kind: PasswordLink,
  _previous: FormResult,
  form: FormData,
): Promise<FormResult> {
  if (kind !== "invite" && kind !== "recovery") return invalidLink;
  const token = formValue(form, "token_hash");
  if (!validTokenHash(token)) return invalidLink;
  const password = formValue(form, "password");
  const fields = newPasswordErrors(password, formValue(form, "confirmation"));
  if (fields.password || fields.confirmation) return { kind: "error", fields };

  // A redeemed link can retry a failed update without creating an app session.
  const fingerprint = createHash("sha256").update(`${kind}:${token}`).digest("hex").slice(0, 32);
  const grant = await requestAuth(true, {
    name: `train-e-password-${fingerprint}`,
    path: passwordPaths[kind],
    maxAge: PASSWORD_COOKIE_AGE,
  });
  if (!grant) return unavailable;

  if (!grant.hasSession) {
    const { data, error } = await grant.auth.verifyOtp({
      token_hash: token,
      type: kind,
    });
    if (error) return isUnavailable(error) || error.status === 429 ? unavailable : invalidLink;
    if (!data.session) return invalidLink;
  }

  const { error } = await grant.auth.updateUser({ password });
  if (error) {
    if (error.code === "same_password") {
      return {
        kind: "error",
        fields: {
          password: "Choose a password different from your current one.",
        },
      };
    }
    if (error.code === "weak_password") {
      return {
        kind: "error",
        fields: { password: "Choose a stronger password." },
      };
    }
    if (error.status === 401 || error.status === 403 || error.name === "AuthSessionMissingError") {
      grant.clear();
      return invalidLink;
    }
    return {
      kind: "error",
      message: "The password could not be saved. Try again in a moment.",
    };
  }

  // Clear both cookie scopes even if provider sign-out returns an error.
  try {
    await grant.auth.signOut({ scope: "global" });
  } finally {
    grant.clear();
    (await requestAuth(true))?.clear();
  }
  redirect(kind === "invite" ? "/sign-in?notice=password-set" : "/sign-in?notice=password-reset");
}

function isUnavailable(error: AuthError) {
  return (
    error.name === "AuthRetryableFetchError" || error.status === 0 || (error.status ?? 0) >= 500
  );
}
