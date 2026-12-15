import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard } from "../../components/auth-card";
import { CredentialsForm } from "../../components/auth-forms";

export const metadata: Metadata = { title: "Forgot password" };

export default function ForgotPasswordPage() {
  return (
    <AuthCard
      title="Forgot password?"
      description="Enter your college email to request a password reset link."
    >
      <CredentialsForm mode="forgot-password" />
      <Link className="text-link auth-return" href="/sign-in">
        Back to sign in
      </Link>
    </AuthCard>
  );
}
