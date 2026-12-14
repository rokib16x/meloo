import Link from "next/link";
import { PageHeader, StatusBar } from "../../../ui/page-header";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { getLandedCost, listLcs } from "@modules/landed_cost/service";
import { listParties } from "@modules/contacts/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { billCostAction, deleteCostAction, postCostAction } from "../../actions";
import { CostForm } from "../../cost-form";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function CostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const cost = await getLandedCost(s, id).catch(() => notFound());
  const draft = cost.status === "draft";
  const canPost = await userCan(s, "landed_cost.cost", "post");
  const [lcs, outlets, receipts, { rows: suppliers }] = await Promise.all([
    listLcs(s),
    outletChoices(s, catalogue, "landed_cost.cost", "create"),
    withTenant(s.tenantId, async (tx) => (await tx.query("SELECT r.id, r.number, o.number AS po FROM receipt r JOIN purchase_order o ON o.id = r.order_id WHERE r.status = 'done' ORDER BY r.created_at DESC LIMIT 200")).rows),
    listParties(s, { role: "supplier", pageSize: 200 }),
  ]);
  const billing = (await withTenant(s.tenantId, async (tx) => (await tx.query("SELECT 1 FROM module_state WHERE module = 'billing' AND state = 'installed'")).rowCount)) === 1;
  return (
    <main>
      <PageHeader back={{ href: "/imports/costs", label: t("Landed costs") }} title={cost.number ?? t("Draft landed cost")} sub={<>{cost.description} · {t("total {total}", { total: cost.total })}</>}
        status={<StatusBar steps={[{ key: "draft", label: t("Draft") }, { key: "posted", label: t("Posted") }]} current={cost.status} cancelled={undefined} />} />
      {draft ? (
        <div className="card"><CostForm cost={cost} receipts={receipts.map((r) => ({ id: r.id, label: `${r.number} (${r.po})` }))} lcs={lcs} outlets={outlets} /></div>
      ) : (
        <>
          <div className="scroll"><table className="data"><thead><tr><th>{t("Receipt")}</th><th>{t("Goods")}</th><th>{t("Batch")}</th><th style={{ textAlign: "right" }}>{t("Share")}</th><th style={{ textAlign: "right" }}>{t("Onto stock")}</th><th style={{ textAlign: "right" }}>{t("Already sold")}</th></tr></thead>
            <tbody>{cost.targets.map((x) => <tr key={x.id}><td>{x.receipt_number}</td><td>{x.product_name}</td><td className="mono">{x.lot_code}</td><td className="num" style={{ textAlign: "right" }}>{x.allocated}</td><td className="num" style={{ textAlign: "right" }}>{x.to_stock}</td><td className="num" style={{ textAlign: "right" }}>{x.to_cogs}</td></tr>)}</tbody></table></div>
          {cost.move_id && <p><Link href={`/accounting/entries/${cost.move_id}`}>{t("See the accounting entry")}</Link></p>}
          {billing && (
            <>
              <h2>{t("Record the supplier's bill")}</h2>
              <div className="card">
                <Form action={billCostAction} submit={t("Draft bill")}>
                  <input type="hidden" name="id" value={cost.id} />
                  <label>{t("Supplier (customs agent, forwarder...)")}<select name="supplierId">{suppliers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                  <label>{t("Their invoice number")}<input name="supplierRef" /></label>
                </Form>
              </div>
            </>
          )}
        </>
      )}
      <div className="toolbar">
        {draft && canPost && <Form action={postCostAction} submit={t("Post: spread onto the goods")} className=""><input type="hidden" name="id" value={cost.id} /></Form>}
        {draft && <RowMenu><Form action={deleteCostAction} submit={t("Delete draft")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={cost.id} /></Form></RowMenu>}
      </div>
    </main>
  );
}
