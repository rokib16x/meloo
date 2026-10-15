import Link from "next/link";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { requireSession, userHasGroup } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { planUninstall } from "@/platform/modules/installer";
import { ActionForm } from "../../action-form";
import { uninstallAction } from "../../actions";
import { getT } from "@/i18n/server";

export const dynamic = "force-dynamic";

export default async function UninstallPage({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const m = catalogue.get(name);
  if (!m) notFound();
  const session = await requireSession();
  if (!(await userHasGroup(session, "base.apps_admin"))) notFound();

  const t = await getT();
  const plan = await withTenant(session.tenantId, (tx) => planUninstall(tx, catalogue, name));
  const label = (n: string) => t(catalogue.get(n)?.label ?? n);
  const rows = plan.dataImpact.reduce((sum, d) => sum + d.rows, 0);

  return (
    <main style={{ maxWidth: 640 }}>
      <h1>{t("Uninstall {app}?", { app: t(m.label) })}</h1>
      {plan.blockers.length > 0 ? (
        <>
          {plan.blockers.map((b) => (
            <p key={b} className="badge bad msg">
              {b}
            </p>
          ))}
          <p>
            <Link href="/apps">{t("Back to apps")}</Link>
          </p>
        </>
      ) : plan.keptRecords.length > 0 ? (
        <>
          <p className="badge bad msg">
            {t("{app} can't be uninstalled because it holds records that are part of your history ({records}).", { app: t(m.label), records: plan.keptRecords.map((k) => t("{rows} in {table}", { rows: k.rows, table: k.table })).join(", ") })}
          </p>
          <p>{t("Disable it instead: it disappears for everyone, your records stay, and you can switch it back on any time.")}</p>
          <p>
            <Link href="/apps">{t("Back to apps")}</Link>
          </p>
        </>
      ) : (
        <>
          <p className="lead">
            {t("This removes {apps}, their permissions and their menus.", { apps: plan.remove.map(label).join(", ") })}{" "}
            <strong>{rows === 1 ? t("{n} record will be deleted and cannot be recovered.", { n: rows }) : t("{n} records will be deleted and cannot be recovered.", { n: rows })}</strong>
          </p>
          {plan.dataImpact.length > 0 && (
            <ul>
              {plan.dataImpact.map((d) => (
                <li key={d.table}>
                  {d.rows === 1 ? t("{app}: {n} record", { app: label(d.module), n: d.rows }) : t("{app}: {n} records", { app: label(d.module), n: d.rows })}
                </li>
              ))}
            </ul>
          )}
          <p className="muted">{t("Want to keep your data? Disable the app instead; you can turn it back on any time.")}</p>
          <ActionForm action={uninstallAction} module={name} label={t("Delete data and uninstall")}>
            <label style={{ display: "block", margin: "12px 0" }}>
              <input type="checkbox" name="confirm" value="yes" /> {t("I understand this deletes the data listed above.")}
            </label>
          </ActionForm>
          <Link className="btn ghost" href="/apps">
            {t("Cancel")}
          </Link>
        </>
      )}
    </main>
  );
}
