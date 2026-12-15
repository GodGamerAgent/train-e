import { AdminNav, PortalHeading } from "@/components/access-layout";
import { InterviewAssignmentForm } from "@/components/interviews";
import { requireRole } from "@/lib/access/server";

export default async function InterviewAccess() {
  const { client } = await requireRole("admin");
  const [courses, roles] = await Promise.all([
    client.from("courses").select("id,title").order("title"),
    client.from("member_roles").select("member_id,members(email)").eq("role", "interviewer"),
  ]);
  if (courses.error || roles.error) throw new Error("Could not load courses and interviewers.");
  return (
    <>
      <PortalHeading title="Interview access">
        <AdminNav page="interviews" />
      </PortalHeading>
      <InterviewAssignmentForm
        courses={courses.data}
        interviewers={roles.data.flatMap((role) =>
          role.members ? [{ id: role.member_id, email: role.members.email }] : [],
        )}
      />
    </>
  );
}
