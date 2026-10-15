import Link from "next/link";
import { notFound } from "next/navigation";
import { requireGroup } from "@/platform/auth/next";
import { listRoles, listUsers } from "@/platform/identity/admin";
import { listOutlets } from "@/platform/org/outlets";
import { Form } from "../../../ui/form";
import { resetPasswordAction, resetTwoFactorAction, saveUserAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireGroup("base.security_admin");
  const actor = { tenantId: s.tenantId, userId: s.userId };
  const [users, roles, outlets] = await Promise.all([listUsers(actor), listRoles(actor), listOutlets(actor)]);
  const user = users.find((u) => u.id === id);
  if (!user) notFound();
  const places = outlets.filter((o) => o.isActive || user.roles.some((r) => r.scopeId === o.id));
  // A role can be held in several places; the form edits the first and carries the rest through unchanged.
  const byRole = new Map<string, typeof user.roles>();
  for (const r of user.roles) byRole.set(r.id, [...(byRole.get(r.id) ?? []), r]);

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
              {roles.map((r) => {
                const held = byRole.get(r.id) ?? [];
                const scopable = r.groups.some((g) => g.scopable);
                return (
                  <div key={r.id} style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                    <label style={{ minWidth: 180 }}>
                      <input type="checkbox" name="roleIds" value={r.id} defaultChecked={held.length > 0} /> {r.name}
                    </label>
                    {scopable ? (
                      <select name={`scope:${r.id}`} defaultValue={held[0]?.scopeId ?? ""} aria-label={`Where ${r.name} applies`}>
                        <option value="">Whole company</option>
                        {places.filter((o) => o.kind !== "company").map((o) => (
                          <option key={o.id} value={o.id}>
                            {"— ".repeat(o.depth - 1)}
                            {o.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="muted">Company-wide only</span>
                    )}
                    {held.slice(1).map((h) => (
                      <span key={h.scopeId ?? "all"}>
                        <input type="hidden" name="extra" value={`${r.id}|${h.scopeId ?? ""}`} />
                        <span className="chip">+ {h.scopeName ?? "Whole company"}</span>
                      </span>
                    ))}
                  </div>
                );
              })}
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

      <h2>Two-factor sign-in</h2>
      <div className="card">
        <Form action={resetTwoFactorAction} submit="Remove two-factor">
          <input type="hidden" name="id" value={user.id} />
          <span className="muted">Use this if they lost their phone and their recovery codes. It is recorded in the activity log, and they are signed out.</span>
        </Form>
      </div>
    </main>
  );
}
