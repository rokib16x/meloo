import Link from "next/link";
import { requireAnyGroup, userHasGroup } from "@/platform/auth/next";
import { listOutlets } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { createOutletAction } from "../actions";
import { getT } from "@/i18n/server";
import { AddDialog } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function OutletsPage() {
  const t = await getT();
  const s = await requireAnyGroup(["base.org_admin", "base.security_admin"]);
  const outlets = await listOutlets({ tenantId: s.tenantId, userId: s.userId });
  const canEdit = await userHasGroup(s, "base.org_admin");
  const parents = outlets.filter((o) => o.kind !== "outlet" && o.isActive);

  return (
    <main>
      <p>
        <Link href="/settings">← {t("Settings")}</Link>
      </p>
      <h1>{t("Outlets and regions")}</h1>
      <p className="lead">{t("Your company is the top of the tree. Group outlets into regions, and give people roles for a whole region or a single outlet.")}</p>
      <div className="scroll">
        <table className="data">
          <thead>
            <tr>
              <th>{t("Name")}</th>
              <th>{t("Type")}</th>
              <th>{t("Code")}</th>
              <th>{t("Status")}</th>
            </tr>
          </thead>
          <tbody>
            {outlets.map((o) => (
              <tr key={o.id}>
                <td style={{ paddingLeft: 14 + o.depth * 24 }}>{canEdit ? <Link href={`/settings/outlets/${o.id}`}>{o.name}</Link> : o.name}</td>
                <td>{o.kind === "company" ? t("Company") : o.kind === "region" ? t("Region") : t("Outlet")}</td>
                <td className="mono">{o.code ?? ""}</td>
                <td>{o.isActive ? <span className="badge ok">{t("Active")}</span> : <span className="badge bad">{t("Off")}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {canEdit && (
        <>
          <h2>{t("Add a place")}</h2>
          <AddDialog title={t("Add")} trigger={t("New")} where="top">
            <Form action={createOutletAction} submit={t("Add")}>
              <label>
                {t("Name")}
                <input name="name" required />
              </label>
              <label>
                {t("Type")}
                <select name="kind" defaultValue="outlet">
                  <option value="outlet">{t("Outlet (a shop, branch or warehouse)")}</option>
                  <option value="region">{t("Region (a group of outlets)")}</option>
                </select>
              </label>
              <label>
                {t("Inside")}
                <select name="parentId" defaultValue={parents[0]?.id}>
                  {parents.map((p) => (
                    <option key={p.id} value={p.id}>
                      {"— ".repeat(p.depth)}
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("Code (optional, must be unique)")}
                <input name="code" maxLength={12} />
              </label>
            </Form>
          </AddDialog>
        </>
      )}
    </main>
  );
}
