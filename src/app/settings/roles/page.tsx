import Link from "next/link";
import { requireGroup } from "@/platform/auth/next";
import { listRoles } from "@/platform/identity/admin";
import { getT } from "@/i18n/server";

export const dynamic = "force-dynamic";

export default async function RolesPage() {
  const t = await getT();
  const s = await requireGroup("base.security_admin");
  const roles = await listRoles({ tenantId: s.tenantId, userId: s.userId });
  return (
    <main>
      <p>
        <Link href="/settings">← {t("Settings")}</Link>
      </p>
      <h1>{t("Roles")}</h1>
      <p className="lead">{t("A role is a bundle of permissions you give to people. Roles that come with an app are fixed; make your own to mix and match.")}</p>
      <div className="toolbar">
        <Link className="btn" href="/settings/roles/new">
          {t("New role")}
        </Link>
      </div>
      <div className="scroll">
        <table className="data">
          <thead>
            <tr>
              <th>{t("Role")}</th>
              <th>{t("Permissions")}</th>
              <th>{t("People")}</th>
            </tr>
          </thead>
          <tbody>
            {roles.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link href={`/settings/roles/${r.id}`}>{r.name}</Link>
                  {r.module && <div className="muted">{t("Comes with {app}", { app: t(r.module) })}</div>}
                </td>
                <td>
                  <div className="chips">
                    {r.groups.map((g) => (
                      <span className="chip" key={g.id}>{t(g.label)}</span>
                    ))}
                  </div>
                </td>
                <td>{r.userCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
