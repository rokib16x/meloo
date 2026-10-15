import Link from "next/link";
import { requireGroup } from "@/platform/auth/next";
import { listRoles, listUsers } from "@/platform/identity/admin";
import { Form } from "../../ui/form";
import { createUserAction, inviteUserAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const s = await requireGroup("base.security_admin");
  const actor = { tenantId: s.tenantId, userId: s.userId };
  const [users, roles] = await Promise.all([listUsers(actor), listRoles(actor)]);

  return (
    <main>
      <p>
        <Link href="/settings">← Settings</Link>
      </p>
      <h1>Users</h1>
      <div className="scroll">
        <table className="data">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Roles</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>
                  <Link href={`/settings/users/${u.id}`}>{u.name}</Link>
                </td>
                <td>{u.email}</td>
                <td>
                  <div className="chips">
                    {u.roles.length ? u.roles.map((r) => <span className="chip" key={`${r.id}${r.scopeId ?? ""}`}>{r.name}{r.scopeName ? ` · ${r.scopeName}` : ""}</span>) : <span className="muted">No access</span>}
                  </div>
                </td>
                <td>
                  {!u.isActive ? <span className="badge bad">Off</span> : u.locked ? <span className="badge warn">Locked</span> : u.mustChangePassword ? <span className="badge info">Invited</span> : <span className="badge ok">Active</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Invite by email</h2>
      <div className="card" style={{ maxWidth: 520 }}>
        <Form action={inviteUserAction} submit="Send invitation">
          <label>
            Name
            <input name="name" required autoComplete="off" />
          </label>
          <label>
            Email
            <input name="email" type="email" required autoComplete="off" />
            <span className="muted">They get a link to choose their own password. Nobody else ever sees it.</span>
          </label>
          <fieldset>
            <legend>Roles</legend>
            <div className="checks">
              {roles.map((r) => (
                <label key={r.id}>
                  <input type="checkbox" name="roleIds" value={r.id} /> {r.name}
                </label>
              ))}
            </div>
          </fieldset>
        </Form>
      </div>

      <h2>Add a user with a temporary password</h2>
      <div className="card" style={{ maxWidth: 520 }}>
        <Form action={createUserAction} submit="Add user">
          <label>
            Name
            <input name="name" required autoComplete="off" />
          </label>
          <label>
            Email
            <input name="email" type="email" required autoComplete="off" />
          </label>
          <label>
            Temporary password
            <input name="password" type="password" minLength={10} required autoComplete="new-password" />
            <span className="muted">At least 10 characters. They will be asked to choose their own at first sign-in.</span>
          </label>
          <fieldset>
            <legend>Roles</legend>
            <div className="checks">
              {roles.map((r) => (
                <label key={r.id}>
                  <input type="checkbox" name="roleIds" value={r.id} /> {r.name}
                </label>
              ))}
            </div>
          </fieldset>
        </Form>
      </div>
    </main>
  );
}
