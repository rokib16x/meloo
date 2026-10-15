import Link from "next/link";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { requireSession, userHasGroup } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { planUninstall } from "@/platform/modules/installer";
import { ActionForm } from "../../action-form";
import { uninstallAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function UninstallPage({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const m = catalogue.get(name);
  if (!m) notFound();
  const session = await requireSession();
  if (!(await userHasGroup(session, "base.apps_admin"))) notFound();

  const plan = await withTenant(session.tenantId, (tx) => planUninstall(tx, catalogue, name));
  const label = (n: string) => catalogue.get(n)?.label ?? n;
  const rows = plan.dataImpact.reduce((sum, d) => sum + d.rows, 0);

  return (
    <main style={{ maxWidth: 640 }}>
      <h1>Uninstall {m.label}?</h1>
      {plan.blockers.length > 0 ? (
        <>
          {plan.blockers.map((b) => (
            <p key={b} className="badge bad" style={{ display: "block", borderRadius: 8, padding: "10px 14px" }}>
              {b}
            </p>
          ))}
          <p>
            <Link href="/apps">Back to apps</Link>
          </p>
        </>
      ) : plan.keptRecords.length > 0 ? (
        <>
          <p className="badge bad" style={{ display: "block", borderRadius: 8, padding: "10px 14px" }}>
            {m.label} can&apos;t be uninstalled because it holds records that are part of your history ({plan.keptRecords.map((k) => `${k.rows} in ${k.table}`).join(", ")}).
          </p>
          <p>Disable it instead: it disappears for everyone, your records stay, and you can switch it back on any time.</p>
          <p>
            <Link href="/apps">Back to apps</Link>
          </p>
        </>
      ) : (
        <>
          <p className="lead">
            This removes {plan.remove.map(label).join(", ")}, their permissions and their menus.{" "}
            <strong>{rows} record{rows === 1 ? "" : "s"} will be deleted</strong> and cannot be recovered.
          </p>
          {plan.dataImpact.length > 0 && (
            <ul>
              {plan.dataImpact.map((d) => (
                <li key={d.table}>
                  {label(d.module)}: {d.rows} record{d.rows === 1 ? "" : "s"}
                </li>
              ))}
            </ul>
          )}
          <p className="muted">Want to keep your data? Disable the app instead; you can turn it back on any time.</p>
          <ActionForm action={uninstallAction} module={name} label="Delete data and uninstall">
            <label style={{ display: "block", margin: "12px 0" }}>
              <input type="checkbox" name="confirm" value="yes" /> I understand this deletes the data listed above.
            </label>
          </ActionForm>
          <Link className="btn ghost" href="/apps">
            Cancel
          </Link>
        </>
      )}
    </main>
  );
}
