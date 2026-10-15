import Link from "next/link";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { listJournals } from "@modules/accounting/service";
import { listInvoices } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { batchPayAction } from "../../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function PaymentRun({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const kind = (await searchParams).kind === "in" ? "in" : "out";
  const s = await requireSession();
  const t = await getT();
  if (!(await userCan(s, "billing.payment", "pay"))) notFound();
  const [{ rows }, journals, outlets] = await Promise.all([
    listInvoices(s, { kinds: [kind === "in" ? "out_invoice" : "in_bill"], unpaidOnly: true, pageSize: 200 }),
    listJournals(s),
    outletChoices(s, catalogue, "billing.payment", "create"),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <main>
      <nav className="crumbs" aria-label={t("Breadcrumb")}><Link href="/billing/payments">← {t("Payments")}</Link></nav>
      <h1>{kind === "in" ? t("Collect several invoices") : t("Pay several bills")}</h1>
      <p className="lead">{kind === "in" ? t("Tick what you are collecting. One payment is made per customer for exactly what is still owed on the ticked documents.") : t("Tick what you are paying. One payment is made per supplier for exactly what is still owed on the ticked documents.")}</p>
      <Form action={batchPayAction} submit={kind === "in" ? t("Record receipts") : t("Record payments")}>
        <input type="hidden" name="kind" value={kind} />
        <div className="scroll"><table className="data">
          <thead><tr><th /><th>{t("Number")}</th><th>{kind === "in" ? t("Customer") : t("Supplier")}</th><th>{t("Due")}</th><th style={right}>{t("Still owed")}</th></tr></thead>
          <tbody>
            {rows.map((i) => <tr key={i.id}><td><input type="checkbox" name="invoiceIds" value={i.id} aria-label={t("Select {number}", { number: i.number ?? "" })} /></td><td>{i.number}</td><td>{i.party_name}</td><td>{i.due_date}</td><td className="num" style={right}>{Number(i.residual).toFixed(2)}</td></tr>)}
            {rows.length === 0 && <tr><td colSpan={5} className="muted">{kind === "in" ? t("Nothing is waiting to be collected.") : t("Nothing is waiting to be paid.")}</td></tr>}
          </tbody>
        </table></div>
        <label>{t("Date")}<input name="date" type="date" defaultValue={today} required /></label>
        <label>{t("Through")}<select name="journalId">{journals.filter((j) => j.kind === "bank" || j.kind === "cash").map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
        <label>{t("Outlet")}<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
      </Form>
    </main>
  );
}
