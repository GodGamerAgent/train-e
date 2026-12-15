import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard } from "../../../components/auth-card";
import { PasswordForm } from "../../../components/auth-forms";

export const metadata: Metadata = { title: "Reset your password", referrer: "no-referrer" };

export default function ResetPasswordPage() {
  return (
    <AuthCard
      title="Reset your password"
      description="Choose a new password for your Train-e account."
    >
      <PasswordForm kind="recovery" />
      <Link className="text-link auth-return" href="/sign-in">
        Back to sign in
      </Link>
    </AuthCard>
  );
}
