import Link from "next/link";
import type { ReactNode } from "react";

export function PortalHeading({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <header className="portal-heading">
      {children}
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </header>
  );
}

export function AdminNav({ page }: { page: "users" | "access" | "interviews" | "operations" }) {
  return (
    <nav className="portal-nav" aria-label="Administration">
      <Link href="/account">Account</Link>
      <Link href="/admin/users" aria-current={page === "users" ? "page" : undefined}>
        Users and roles
      </Link>
      <Link href="/admin/access" aria-current={page === "access" ? "page" : undefined}>
        Course access
      </Link>
      <Link href="/admin/interviews" aria-current={page === "interviews" ? "page" : undefined}>Interview access</Link>
    <Link href="/admin/operations" aria-current={page === "operations" ? "page" : undefined}>Pilot operations</Link>
    </nav>
  );
}

export function AdminTable({ title, children }: { title: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll wide records.
    <section className="admin-table" aria-label={title} tabIndex={0}>
      <table aria-label={title}>{children}</table>
    </section>
  );
}
