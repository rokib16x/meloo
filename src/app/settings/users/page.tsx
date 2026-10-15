import Link from "next/link";
import { requireGroup } from "@/platform/auth/next";
import { listRoles, listUsers } from "@/platform/identity/admin";
import { Form } from "../../ui/form";
import { createUserAction, inviteUserAction } from "../actions";
import { getT } from "@/i18n/server";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const t = await getT();
  const s = await requireGroup("base.security_admin");
  const actor = { tenantId: s.tenantId, userId: s.userId };
  const [users, roles] = await Promise.all([listUsers(actor), listRoles(actor)]);

  return (
    <main>
      <p>
        <Link href="/settings">← {t("Settings")}</Link>
      </p>
      <h1>{t("Users")}</h1>
      <div className="scroll">
        <table className="data">
          <thead>
            <tr>
              <th>{t("Name")}</th>
              <th>{t("Email")}</th>
              <th>{t("Roles")}</th>
              <th>{t("Status")}</th>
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
                    {u.roles.length ? u.roles.map((r) => <span className="chip" key={`${r.id}${r.scopeId ?? ""}`}>{t(r.name)}{r.scopeName ? ` · ${r.scopeName}` : ""}</span>) : <span className="muted">{t("No access")}</span>}
                  </div>
                </td>
                <td>
                  {!u.isActive ? <span className="badge bad">{t("Off")}</span> : u.locked ? <span className="badge warn">{t("Locked")}</span> : u.mustChangePassword ? <span className="badge info">{t("Invited")}</span> : <span className="badge ok">{t("Active")}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>{t("Invite by email")}</h2>
      <div className="card" style={{ maxWidth: 520 }}>
        <Form action={inviteUserAction} submit={t("Send invitation")}>
          <label>
            {t("Name")}
            <input name="name" required autoComplete="off" />
          </label>
          <label>
            {t("Email")}
            <input name="email" type="email" required autoComplete="off" />
            <span className="muted">{t("They get a link to choose their own password. Nobody else ever sees it.")}</span>
          </label>
          <fieldset>
            <legend>{t("Roles")}</legend>
            <div className="checks">
              {roles.map((r) => (
                <label key={r.id}>
                  <input type="checkbox" name="roleIds" value={r.id} /> {t(r.name)}
                </label>
              ))}
            </div>
          </fieldset>
        </Form>
      </div>

      <h2>{t("Add a user with a temporary password")}</h2>
      <div className="card" style={{ maxWidth: 520 }}>
        <Form action={createUserAction} submit={t("Add user")}>
          <label>
            {t("Name")}
            <input name="name" required autoComplete="off" />
          </label>
          <label>
            {t("Email")}
            <input name="email" type="email" required autoComplete="off" />
          </label>
          <label>
            {t("Temporary password")}
            <input name="password" type="password" minLength={10} required autoComplete="new-password" />
            <span className="muted">{t("At least 10 characters. They will be asked to choose their own at first sign-in.")}</span>
          </label>
          <fieldset>
            <legend>{t("Roles")}</legend>
            <div className="checks">
              {roles.map((r) => (
                <label key={r.id}>
                  <input type="checkbox" name="roleIds" value={r.id} /> {t(r.name)}
                </label>
              ))}
            </div>
          </fieldset>
        </Form>
      </div>
    </main>
  );
}
