import Link from "next/link";
import { notFound } from "next/navigation";
import { requireGroup } from "@/platform/auth/next";
import { listRoles, listUsers } from "@/platform/identity/admin";
import { Form } from "../../../ui/form";
import { resetPasswordAction, saveUserAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireGroup("base.security_admin");
  const actor = { tenantId: s.tenantId, userId: s.userId };
  const [users, roles] = await Promise.all([listUsers(actor), listRoles(actor)]);
  const user = users.find((u) => u.id === id);
  if (!user) notFound();
  const has = new Set(user.roles.map((r) => r.id));

  return (
    <main style={{ maxWidth: 560 }}>
      <p>
        <Link href="/settings/users">← Users</Link>
      </p>
      <h1>{user.name}</h1>
      <p className="muted">{user.email}</p>

      <div className="card">
        <Form action={saveUserAction} submit="Save">
          <input type="hidden" name="id" value={user.id} />
          <label>
            Name
            <input name="name" defaultValue={user.name} required />
          </label>
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
            <input type="checkbox" name="active" value="yes" defaultChecked={user.isActive} /> Can sign in
          </label>
          <fieldset>
            <legend>Roles</legend>
            <div className="checks">
              {roles.map((r) => (
                <label key={r.id}>
                  <input type="checkbox" name="roleIds" value={r.id} defaultChecked={has.has(r.id)} /> {r.name}
                </label>
              ))}
            </div>
          </fieldset>
        </Form>
      </div>

      <h2>Reset password</h2>
      <div className="card">
        <Form action={resetPasswordAction} submit="Reset password">
          <input type="hidden" name="id" value={user.id} />
          <label>
            New temporary password
            <input name="password" type="password" minLength={10} required autoComplete="new-password" />
          </label>
          <span className="muted">They are signed out everywhere and must choose their own password at next sign-in.</span>
        </Form>
      </div>
    </main>
  );
}
