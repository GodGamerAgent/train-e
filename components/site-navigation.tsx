"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ThemeToggle } from "./theme-toggle";

export function SiteNavigation() {
  const path = usePathname();
  const inCourses =
    path === "/courses" || path.startsWith("/courses/") || path.startsWith("/instructor");
  return (
    <nav className="site-nav" aria-label="Main navigation">
      <Link href="/courses" aria-current={inCourses ? "location" : undefined}>
        Courses
      </Link>
      <Link href="/account" aria-current={path === "/account" ? "page" : undefined}>
        Account
      </Link>
      <ThemeToggle />
    </nav>
  );
}
