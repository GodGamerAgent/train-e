import { notFound } from "next/navigation";
import { BankProblemView } from "@/features/code-workbench/components/ProblemBank";
import { loadBankProblem, publicProblem } from "@/features/code-workbench/services/problems";
import { isCourseSlug } from "@/lib/access/forms";
import { requirePrincipal } from "@/lib/access/server";

export default async function WorkbenchProblemPage({ params }: PageProps<"/workbench/[slug]">) {
  const { slug } = await params;
  const principal = await requirePrincipal();
  if (!isCourseSlug(slug)) notFound();
  const problem = await loadBankProblem({ slug });
  if (!problem) notFound();
  return (
    <BankProblemView problem={publicProblem(problem)} admin={principal.roles.includes("admin")} />
  );
}
