import Link from "next/link";
import { listLandedCosts } from "@modules/landed_cost/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function CostsPage() {
  const s = await requireSession();
  const t = await getT();
  const costs = await orNotFound(listLandedCosts(s));
  const canAdd = await userCan(s, "landed_cost.cost", "create");
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Landed costs") }]} />
      {canAdd && <p><Link className="btn" href="/imports/costs/new">{t("New landed cost")}</Link></p>}
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("Number")}</th><th>{t("Date")}</th><th>{t("Description")}</th><th>{t("Spread by")}</th><th>{t("Status")}</th><th style={{ textAlign: "right" }}>{t("Total")}</th></tr></thead>
          <tbody>
            {costs.map((c) => (
              <tr key={c.id}><td><Link href={`/imports/costs/${c.id}`}>{c.number ?? t("Draft")}</Link></td><td>{c.cost_date}</td><td>{c.description}</td><td>{c.method === "value" ? t("value") : t("quantity")}</td>
                <td><span className={`badge ${c.status === "posted" ? "ok" : "info"}`}>{t(c.status)}</span></td><td className="num" style={{ textAlign: "right" }}>{c.total}</td></tr>
            ))}
            {costs.length === 0 && <tr><td colSpan={6} className="muted">{t("None yet.")}</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}
