import Link from "next/link";
import { notFound } from "next/navigation";
import { requireGroup } from "@/platform/auth/next";
import { listGroups, listRoles } from "@/platform/identity/admin";
import { Form } from "../../../ui/form";
import { deleteRoleAction } from "../../actions";
import { RoleEditor } from "../role-editor";

export const dynamic = "force-dynamic";

export default async function RolePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireGroup("base.security_admin");
  const actor = { tenantId: s.tenantId, userId: s.userId };
  const [roles, groups] = await Promise.all([listRoles(actor), listGroups(actor)]);
  const role = roles.find((r) => r.id === id);
  if (!role) notFound();
  const fixed = role.module !== null;

  return (
    <main style={{ maxWidth: 560 }}>
      <p>
        <Link href="/settings/roles">← Roles</Link>
      </p>
      <h1>{role.name}</h1>
      {fixed && <p className="note">This role comes with the {role.module} app, so it can&apos;t be edited. Create your own role to change access.</p>}
      <div className="card" style={{ marginTop: 16 }}>
        <RoleEditor id={role.id} name={role.name} selected={new Set(role.groups.map((g) => g.id))} groups={groups} readOnly={fixed} />
      </div>
      {!fixed && (
        <>
          <h2>Delete role</h2>
          <div className="card">
            <p className="muted">{role.userCount} {role.userCount === 1 ? "person has" : "people have"} this role and will lose the access it gives.</p>
            <Form action={deleteRoleAction} submit="Delete role">
              <input type="hidden" name="id" value={role.id} />
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
                <input type="checkbox" name="confirm" value="yes" /> I want to delete this role.
              </label>
            </Form>
          </div>
        </>
      )}
    </main>
  );
}
