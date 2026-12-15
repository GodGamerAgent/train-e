import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard } from "../../components/auth-card";
import { CredentialsForm } from "../../components/auth-forms";

export const metadata: Metadata = { title: "Sign in" };

const notices = {
  "password-set": "Your password is set. You can sign in now.",
  "password-reset": "Your password was reset. Sign in with your new password.",
  "signed-out": "You signed out.",
};

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { notice } = await searchParams;
  const message =
    typeof notice === "string" && Object.hasOwn(notices, notice)
      ? notices[notice as keyof typeof notices]
      : null;

  return (
    <AuthCard
      title="Sign in"
      description="Use the college email address where you received your Train-e invitation."
    >
      {message && (
        <p className="auth-feedback auth-success auth-notice" role="status">
          {message}
        </p>
      )}
      <CredentialsForm mode="sign-in" />
      <Link className="text-link auth-return" href="/forgot-password">
        Forgot password?
      </Link>
    </AuthCard>
  );
}
