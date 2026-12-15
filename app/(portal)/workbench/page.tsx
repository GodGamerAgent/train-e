import { ProblemBank } from "@/features/code-workbench/components/ProblemBank";
import { bank } from "@/features/code-workbench/services/problems";
import { requirePrincipal } from "@/lib/access/server";

export default async function WorkbenchBankPage() {
  const principal = await requirePrincipal();
  const { data, error } = await bank()
    .select("id, slug, title:definition->>title, difficulty:definition->>difficulty")
    .order("slug");
  if (error) throw new Error("Could not load the question bank.");
  return (
    <ProblemBank
      items={(data ?? []) as unknown as Parameters<typeof ProblemBank>[0]["items"]}
      admin={principal.roles.includes("admin")}
    />
  );
}
