import type { Metadata } from "next";
import Link from "next/link";
import { InviteMemberDialog, ManageRoleDialog } from "@/components/access-forms";
import { AdminNav, AdminTable, PortalHeading } from "@/components/access-layout";
import { roles } from "@/lib/access/forms";
import { requireRole } from "@/lib/access/server";

export const metadata: Metadata = { title: "Users and roles" };
const pageSize = 25;

export default async function AdminUsersPage({ searchParams }: PageProps<"/admin/users">) {
  const { client } = await requireRole("admin");
  const { page: queryPage } = await searchParams;
  const number = typeof queryPage === "string" ? Number(queryPage) : 1;
  const page = Number.isSafeInteger(number) && number > 0 && number <= 100_000 ? number : 1;
  const first = (page - 1) * pageSize;
  const {
    data: members,
    count,
    error,
  } = await client
    .from("members")
    .select("id, email, member_roles(role)", { count: "exact" })
    .order("email")
    .range(first, first + pageSize - 1);
  if (error) throw new Error("Could not load the roster.");

  return (
    <>
      <PortalHeading
        title="Users and roles"
        description="Invite college accounts and manage the roles each person holds."
      >
        <AdminNav page="users" />
      </PortalHeading>
      <section className="panel records-panel" aria-labelledby="roster-heading">
        <div className="section-heading">
          <div>
            <h2 id="roster-heading">Members</h2>
            <p>{count ?? members.length} accounts</p>
          </div>
          <div className="admin-actions">
            <InviteMemberDialog />
            <ManageRoleDialog />
          </div>
        </div>
        {members.length ? (
          <AdminTable title="Member records">
            <thead>
              <tr>
                <th scope="col">Email</th>
                <th scope="col">Roles</th>
              </tr>
            </thead>
            <tbody>
              {members.map(({ id, email, member_roles }) => (
                <tr key={id}>
                  <th scope="row">{email}</th>
                  <td>
                    <div className="role-tags">
                      {member_roles.length
                        ? member_roles
                            .map(({ role }) => roles[role])
                            .sort()
                            .map((role) => <span key={role}>{role}</span>)
                        : "No roles assigned"}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </AdminTable>
        ) : (
          <p>No members on this page.</p>
        )}
        <nav className="portal-nav portal-section" aria-label="Member pages">
          {page > 1 && <Link href={`/admin/users?page=${page - 1}`}>Previous</Link>}
          {(count ?? 0) > first + pageSize && (
            <Link href={`/admin/users?page=${page + 1}`}>Next</Link>
          )}
        </nav>
      </section>
    </>
  );
}
