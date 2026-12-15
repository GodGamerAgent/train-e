import { redirect } from "next/navigation";
import { requireRole } from "@/lib/access/server";

export default async function InstructorCoursesPage() {
  await requireRole("instructor");
  redirect("/courses");
}
