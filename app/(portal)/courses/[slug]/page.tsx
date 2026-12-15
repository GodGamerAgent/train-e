import { notFound } from "next/navigation";
import { CourseEditor } from "@/components/course-editor";
import { StudentCourseView } from "@/components/course-workspace";
import { courseMap, courseWorkspace, loadDraft } from "@/lib/courses/server";
import { getMcpConnectorStatus } from "@/lib/mcp/connector";

export default async function CoursePage({ params, searchParams }: PageProps<"/courses/[slug]">) {
  const { slug } = await params;
  const workspace = await courseWorkspace(slug);
  const initiallyEditing = (await searchParams).edit === "1";
  if (initiallyEditing && !workspace.canEdit) notFound();

  const [version, editor, mcpStatus] = await Promise.all([
    courseMap(workspace),
    workspace.canEdit ? loadDraft(workspace.principal, workspace.course) : null,
    workspace.canEdit ? getMcpConnectorStatus() : null,
  ]);
  if (initiallyEditing && !editor) notFound();
  const published = {
    trackAttempts: workspace.enrolled,
    title: version.version === null ? workspace.course.title : version.title,
    versionLabel:
      version.version === null ? "Awaiting publication" : `Published version ${version.version}`,
    milestones: version.version === null ? [] : version.milestones,
    empty: (
      <section className="panel course-empty">
        <h2>{workspace.enrolled ? "Enrolled" : "Course draft"}</h2>
        <p>Course content will appear here after it’s published.</p>
      </section>
    ),
  };

  return editor && mcpStatus ? (
    <CourseEditor
      slug={slug}
      startingTitle={editor.draft.working_title}
      startingOutline={editor.outline}
      startingRevision={editor.draft.revision}
      latestVersion={editor.latest?.number}
      published={published}
      initiallyEditing={initiallyEditing}
      initialMcpStatus={mcpStatus}
    />
  ) : (
    <StudentCourseView slug={slug} {...published} />
  );
}
