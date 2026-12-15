"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui";
import type { PublicProblem } from "../types/workbench";
import { CodeWorkbench } from "./CodeWorkbench";
import { QuestionConfigurator } from "./QuestionConfigurator";

export function ProblemBank({
  items,
  admin,
}: {
  items: { id: string; slug: string; title: string; difficulty: string }[];
  admin: boolean;
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <section className="panel">
      <div className="section-heading">
        <h1>Coding workbench</h1>
        {admin && <Button onClick={() => setOpen(true)}>Configure Question</Button>}
      </div>
      {items.length ? (
        <ul className="record-list">
          {items.map((item) => (
            <li key={item.id}>
              <Link className="text-link" href={`/workbench/${item.slug}`}>
                {item.title}
              </Link>
              <span>{item.difficulty}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p>There are no questions in the bank yet.</p>
      )}
      {open && (
        <QuestionConfigurator
          close={() => setOpen(false)}
          saved={(slug) => {
            setOpen(false);
            router.push(`/workbench/${slug}`);
          }}
        />
      )}
    </section>
  );
}

export function BankProblemView({ problem, admin }: { problem: PublicProblem; admin: boolean }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <nav className="course-breadcrumbs" aria-label="Workbench">
        <Link href="/workbench">← Question bank</Link>
      </nav>
      <CodeWorkbench
        key={JSON.stringify(problem)}
        problemId={problem.id}
        problem={problem}
        configure={admin ? () => setOpen(true) : undefined}
      />
      {open && (
        <QuestionConfigurator
          problemId={problem.id}
          close={() => setOpen(false)}
          saved={(slug) => {
            setOpen(false);
            if (slug === problem.slug) router.refresh();
            else router.push(`/workbench/${slug}`);
          }}
        />
      )}
    </>
  );
}
