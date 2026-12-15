import Link from "next/link";
import { AdminNav, AdminTable, PortalHeading } from "@/components/access-layout";
import { RosterTools } from "@/components/roster-tools";
import { requireRole } from "@/lib/access/server";

type Event = {
  id: number;
  operation: string;
  created_at: string;
  detail: Record<string, unknown>;
  email: string | null;
  title: string | null;
};

export default async function Operations() {
  const { client } = await requireRole("admin");
  const [courses, events] = await Promise.all([
    client.from("courses").select("id,title,slug").order("title"),
    client.rpc("admin_operational_events", {}),
  ]);
  if (courses.error || events.error) throw new Error("Could not load local operations.");
  const rows = Array.isArray(events.data) ? (events.data as Event[]) : [];
  return (
    <>
      <PortalHeading title="Pilot operations">
        <AdminNav page="operations" />
      </PortalHeading>
      <RosterTools courses={courses.data} />
      <section className="panel workflow-panel">
        <h2>Course progress reports</h2>
        {courses.data.map(({ id, title, slug }) => (
          <Link href={`/instructor/courses/${slug}/progress`} key={id}>
            {title}
          </Link>
        ))}
      </section>
      <section className="panel workflow-panel">
        <h2>Recent operations</h2>
        {!rows.length ? (
          <p>No operations recorded.</p>
        ) : (
          <AdminTable title="Recent operations">
            <thead>
              <tr>
                <th>Time (UTC)</th>
                <th>Operation</th>
                <th>Account</th>
                <th>Course</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((event) => (
                <tr key={event.id}>
                  <td>{event.created_at.slice(0, 16).replace("T", " ")}</td>
                  <td>{event.operation.replaceAll("_", " ")}</td>
                  <td>{event.email ?? "System"}</td>
                  <td>{event.title ?? "—"}</td>
                  <td>
                    {Object.entries(event.detail)
                      .map(([key, value]) => `${key}: ${value}`)
                      .join(" · ") || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </AdminTable>
        )}
      </section>
    </>
  );
}
