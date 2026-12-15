import { notFound, redirect } from "next/navigation";
import { requireRole, scopedCourse } from "@/lib/access/server";

export default async function InstructorCoursePage({
  params,
}: PageProps<"/instructor/courses/[slug]">) {
  const { slug } = await params;
  const principal = await requireRole("instructor");
  if (!(await scopedCourse(principal, "instructor", slug))) notFound();
  redirect(`/courses/${slug}?edit=1`);
}
