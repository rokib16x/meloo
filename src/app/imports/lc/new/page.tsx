import Link from "next/link";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { listJournals } from "@modules/accounting/service";
import { listPurchaseOrders } from "@modules/purchase/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { openLcAction } from "../../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function NewLc() {
  const s = await requireSession();
  const t = await getT();
  if (!(await userCan(s, "landed_cost.lc", "open"))) notFound();
  const [{ rows: orders }, journals, outlets] = await Promise.all([listPurchaseOrders(s, { pageSize: 200 }), listJournals(s), outletChoices(s, catalogue, "landed_cost.lc", "create")]);
  const open = orders.filter((o) => ["confirmed", "received", "done"].includes(o.status));
  const today = new Date().toISOString().slice(0, 10);
  return (
    <main style={{ maxWidth: 520 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/imports">{t("← Letters of credit")}</Link></nav>
      <ControlPanel crumbs={[{ label: t("Open a letter of credit") }]} />
      <div className="card">
        <Form action={openLcAction} submit={t("Open LC")}>
          <label>{t("LC number")}<input name="lcNo" required /></label>
          <label>{t("Purchase order")}<select name="purchaseOrderId">{open.map((o) => <option key={o.id} value={o.id}>{o.number} · {o.supplier_name} · {o.total}</option>)}</select></label>
          <label>{t("Bank")}<input name="bankName" required /></label>
          <label>{t("Opened on")}<input name="openedOn" type="date" defaultValue={today} required /></label>
          <label>{t("LC amount")}<input name="lcAmount" inputMode="decimal" required /></label>
          <label>{t("Margin deposited")}<input name="marginAmount" inputMode="decimal" defaultValue="0" /></label>
          <label>{t("Bank charges")}<input name="chargesAmount" inputMode="decimal" defaultValue="0" /></label>
          <label>{t("Paid from")}<select name="journalId">{journals.filter((j) => j.kind === "bank" || j.kind === "cash").map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
          <label>{t("Outlet")}<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          <label>{t("Note")}<input name="note" /></label>
        </Form>
      </div>
    </main>
  );
}
