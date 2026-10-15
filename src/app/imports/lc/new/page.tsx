import Link from "next/link";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { listJournals } from "@modules/accounting/service";
import { listPurchaseOrders } from "@modules/purchase/service";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { openLcAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function NewLc() {
  const s = await requireSession();
  if (!(await userCan(s, "landed_cost.lc", "open"))) notFound();
  const [{ rows: orders }, journals, outlets] = await Promise.all([listPurchaseOrders(s, { pageSize: 200 }), listJournals(s), outletChoices(s, catalogue, "landed_cost.lc", "create")]);
  const open = orders.filter((o) => ["confirmed", "received", "done"].includes(o.status));
  const today = new Date().toISOString().slice(0, 10);
  return (
    <main style={{ maxWidth: 520 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/imports">← Letters of credit</Link></nav>
      <h1>Open a letter of credit</h1>
      <div className="card">
        <Form action={openLcAction} submit="Open LC">
          <label>LC number<input name="lcNo" required /></label>
          <label>Purchase order<select name="purchaseOrderId">{open.map((o) => <option key={o.id} value={o.id}>{o.number} · {o.supplier_name} · {o.total}</option>)}</select></label>
          <label>Bank<input name="bankName" required /></label>
          <label>Opened on<input name="openedOn" type="date" defaultValue={today} required /></label>
          <label>LC amount<input name="lcAmount" inputMode="decimal" required /></label>
          <label>Margin deposited<input name="marginAmount" inputMode="decimal" defaultValue="0" /></label>
          <label>Bank charges<input name="chargesAmount" inputMode="decimal" defaultValue="0" /></label>
          <label>Paid from<select name="journalId">{journals.filter((j) => j.kind === "bank" || j.kind === "cash").map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
          <label>Outlet<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          <label>Note<input name="note" /></label>
        </Form>
      </div>
    </main>
  );
}
