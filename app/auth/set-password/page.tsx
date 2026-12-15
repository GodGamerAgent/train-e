import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard } from "../../../components/auth-card";
import { PasswordForm } from "../../../components/auth-forms";

export const metadata: Metadata = { title: "Set up your password", referrer: "no-referrer" };

export default function SetPasswordPage() {
  return (
    <AuthCard
      title="Set up your password"
      description="Choose a password to activate your Train-e account."
    >
      <PasswordForm kind="invite" />
      <Link className="text-link auth-return" href="/sign-in">
        Back to sign in
      </Link>
    </AuthCard>
  );
}
