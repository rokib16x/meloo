import Link from "next/link";
import { PageHeader, StatusBar } from "../../../ui/page-header";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { getLandedCost, listLcs } from "@modules/landed_cost/service";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { billCostAction, deleteCostAction, postCostAction } from "../../actions";
import { CostForm } from "../../cost-form";

export const dynamic = "force-dynamic";

export default async function CostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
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
    <main style={{ maxWidth: 760 }}>
      <PageHeader back={{ href: "/imports/costs", label: "Landed costs" }} title={cost.number ?? "Draft landed cost"} sub={<>{cost.description} · total {cost.total}</>}
        status={<StatusBar steps={[{ key: "draft", label: "Draft" }, { key: "posted", label: "Posted" }]} current={cost.status} cancelled={undefined} />} />
      {draft ? (
        <div className="card"><CostForm cost={cost} receipts={receipts.map((r) => ({ id: r.id, label: `${r.number} (${r.po})` }))} lcs={lcs} outlets={outlets} /></div>
      ) : (
        <>
          <div className="scroll"><table className="data"><thead><tr><th>Receipt</th><th>Goods</th><th>Batch</th><th style={{ textAlign: "right" }}>Share</th><th style={{ textAlign: "right" }}>Onto stock</th><th style={{ textAlign: "right" }}>Already sold</th></tr></thead>
            <tbody>{cost.targets.map((t) => <tr key={t.id}><td>{t.receipt_number}</td><td>{t.product_name}</td><td className="mono">{t.lot_code}</td><td className="num" style={{ textAlign: "right" }}>{t.allocated}</td><td className="num" style={{ textAlign: "right" }}>{t.to_stock}</td><td className="num" style={{ textAlign: "right" }}>{t.to_cogs}</td></tr>)}</tbody></table></div>
          {cost.move_id && <p><Link href={`/accounting/entries/${cost.move_id}`}>See the accounting entry</Link></p>}
          {billing && (
            <>
              <h2>Record the supplier&apos;s bill</h2>
              <div className="card">
                <Form action={billCostAction} submit="Draft bill">
                  <input type="hidden" name="id" value={cost.id} />
                  <label>Supplier (customs agent, forwarder...)<select name="supplierId">{suppliers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                  <label>Their invoice number<input name="supplierRef" /></label>
                </Form>
              </div>
            </>
          )}
        </>
      )}
      <div className="toolbar">
        {draft && canPost && <Form action={postCostAction} submit="Post: spread onto the goods" className=""><input type="hidden" name="id" value={cost.id} /></Form>}
        {draft && <Form action={deleteCostAction} submit="Delete draft" className=""><input type="hidden" name="id" value={cost.id} /></Form>}
      </div>
    </main>
  );
}
