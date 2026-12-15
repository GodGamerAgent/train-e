import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "../../components/auth-card";
import { SubmitButton } from "../../components/auth-forms";
import { roles } from "../../lib/access/forms";
import { memberRoles } from "../../lib/access/server";
import { signOut } from "../../lib/auth/actions";
import { requestAuth } from "../../lib/auth/client";
import { loadStudentXpLedger } from "../../lib/xp/server";
import { isLevelId } from "../../lib/courses/outline";

export const metadata: Metadata = { title: "Your account" };

const awardLabels = { assessment: "Quiz", coding: "Coding problem", lesson: "Lesson", assignment: "Assignment", test: "Test" };

const awardDateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export default async function AccountPage({ searchParams }: PageProps<"/account">) {
  const session = await requestAuth();
  if (!session?.hasSession) redirect("/sign-in");

  const {
    data: { user },
    error,
  } = await session.auth.getUser();
  if (error && (error.name === "AuthRetryableFetchError" || (error.status ?? 0) >= 500)) {
    return (
      <AuthCard
        title="Account temporarily unavailable"
        description="Train-e could not verify your session. Try again in a moment."
      >
        <Link className="text-link auth-return" href="/sign-in">
          Back to sign in
        </Link>
      </AuthCard>
    );
  }
  if (!user) redirect("/sign-in");
  const accountRoles = await memberRoles(session.client, user.id);
  const isStudent = accountRoles.includes("student");
  const { xpBefore } = await searchParams;
  const before = typeof xpBefore === "string" && isLevelId(xpBefore) ? xpBefore : undefined;
  const ledger = isStudent ? await loadStudentXpLedger(session.client, before) : null;

  return (
    <div className="account-page">
      <AuthCard title="Your account" description="You’re signed in to Train-e.">
        <dl className="account-details">
          <dt>Email address</dt>
          <dd>{user.email}</dd>
          <dt>Roles</dt>
          <dd>{accountRoles.map((role) => roles[role]).join(", ") || "No roles assigned"}</dd>
        </dl>
        {accountRoles.length > 0 && (
          <nav className="portal-nav portal-section" aria-label="Your workspaces">
            {(isStudent || accountRoles.includes("instructor")) && (
              <Link href="/courses">My courses</Link>
            )}
            <Link href="/workbench">Question bank</Link>
            {accountRoles.includes("instructor") && <Link href="/instructor/tools">Instructor MCP</Link>}
            {accountRoles.includes("interviewer") && <Link href="/interviews">Assigned interviews</Link>}
            {accountRoles.includes("admin") && <Link href="/admin/users">Administration</Link>}
          </nav>
        )}
        <form action={signOut} className="auth-form">
          <SubmitButton label="Sign out" pendingLabel="Signing out…" variant="secondary" />
        </form>
      </AuthCard>

      {ledger && (
        <section className="panel xp-ledger" aria-labelledby="xp-ledger-heading">
          <div className="xp-ledger-header">
            <div>
              <h2 id="xp-ledger-heading">XP ledger</h2>
              <p>
                Published lessons, quizzes, and coding problems can award XP once.
              </p>
            </div>
            <div className="xp-total-box">
              <span className="xp-total-label">Total XP</span>
              <strong className="xp-total-value">{ledger.error ? "Unavailable" : `${ledger.totalXp} XP`}</strong>
            </div>
          </div>

          {ledger.error ? (
            <p className="auth-feedback auth-error" role="alert">
              {ledger.error}
            </p>
          ) : ledger.awards.length === 0 ? (
            <p className="portal-empty">
              {before ? "No older awards." : "No XP awarded yet. Complete eligible published quizzes and coding problems to earn XP."}
            </p>
          ) : (
            <ul className="xp-history-list" aria-label="XP award history">
              {ledger.awards.map((award) => (
                <li key={award.id} className="xp-history-item">
                  <div className="xp-history-copy">
                    <strong>{award.activityTitle}</strong>
                    <p className="xp-history-meta">
                      <span>{award.courseTitle}</span>
                      <span aria-hidden="true">·</span>
                      <span>{awardLabels[award.sourceKind]}</span>
                      {award.hintXpDeduction > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>−{award.hintXpDeduction} XP hint</span>
                        </>
                      )}
                    </p>
                  </div>
                  <div className="xp-history-reward">
                    <span className="xp-award-pill">+{award.xp} XP</span>
                    <time dateTime={award.awardedAt}>
                      {awardDateFormatter.format(new Date(award.awardedAt))}
                    </time>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {(before || ledger.older) && (
            <nav className="portal-nav" aria-label="XP history pages">
              {before && <Link href="/account#xp-ledger-heading">Newest awards</Link>}
              {ledger.older && <Link href={`/account?xpBefore=${ledger.older}#xp-ledger-heading`}>Older awards</Link>}
            </nav>
          )}
        </section>
      )}
    </div>
  );
}
