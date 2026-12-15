import type { ReactNode } from "react";
import { CourseCover } from "./course-cover";

export function AuthCard({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="auth-card" aria-labelledby="auth-title">
      <div className="auth-content">
        <h1 id="auth-title">{title}</h1>
        <p className="auth-description">{description}</p>
        {children}
      </div>
      <div className="auth-art" aria-hidden="true">
        <CourseCover slug="full-stack-development" sizes="(min-width: 832px) 420px, 0px" />
      </div>
    </section>
  );
}
