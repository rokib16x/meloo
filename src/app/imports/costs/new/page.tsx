import Link from "next/link";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { listLcs } from "@modules/landed_cost/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { outletChoices } from "@/platform/org/outlets";
import { userCan } from "../../../ui/can";
import { CostForm } from "../../cost-form";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function NewCost() {
  const s = await requireSession();
  const t = await getT();
  if (!(await userCan(s, "landed_cost.cost", "create"))) notFound();
  const [lcs, outlets, receipts] = await Promise.all([
    listLcs(s),
    outletChoices(s, catalogue, "landed_cost.cost", "create"),
    withTenant(s.tenantId, async (tx) => (await tx.query("SELECT r.id, r.number, o.number AS po FROM receipt r JOIN purchase_order o ON o.id = r.order_id WHERE r.status = 'done' ORDER BY r.created_at DESC LIMIT 200")).rows),
  ]);
  return (
    <main style={{ maxWidth: 640 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/imports/costs">{t("← Landed costs")}</Link></nav>
      <ControlPanel crumbs={[{ label: t("New landed cost") }]} />
      <div className="card"><CostForm receipts={receipts.map((r) => ({ id: r.id, label: `${r.number} (${r.po})` }))} lcs={lcs} outlets={outlets} /></div>
    </main>
  );
}
