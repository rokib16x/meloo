import Link from "next/link";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { activeCurrencies } from "@modules/accounting/currency";
import { listJournals } from "@modules/accounting/service";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { registerPaymentAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function NewPayment() {
  const s = await requireSession();
  if (!(await userCan(s, "billing.payment", "pay"))) notFound();
  const [{ rows: parties }, journals, outlets, currencies] = await Promise.all([listParties(s, { pageSize: 500 }), listJournals(s), outletChoices(s, catalogue, "billing.payment", "create"), activeCurrencies(s).catch(() => [])]);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <main style={{ maxWidth: 520 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/billing/payments">← Payments</Link></nav>
      <h1>Record a payment</h1>
      <div className="card">
        <Form action={registerPaymentAction} submit="Record payment">
          <input type="hidden" name="after" value="/billing/payments" />
          <input type="hidden" name="autoApply" value="yes" />
          <label>Direction<select name="kind"><option value="in">Money received from a customer</option><option value="out">Money paid to a supplier</option></select></label>
          <label>Customer or supplier<select name="partyId">{parties.map((p) => <option key={p.id} value={p.id}>{p.name}{p.is_customer ? " (customer)" : ""}{p.is_supplier ? " (supplier)" : ""}</option>)}</select></label>
          <label>Amount<input name="amount" inputMode="decimal" required /></label>
          {currencies.length > 1 && (
            <>
              <label>Currency<select name="currency">{currencies.map((c) => <option key={c.code} value={c.is_base ? "" : c.code}>{c.code} · {c.name}</option>)}</select></label>
              <label>Exchange rate<input name="fxRate" inputMode="decimal" placeholder="Leave empty to use the rate of the day" /></label>
            </>
          )}
          <label>Date<input name="date" type="date" defaultValue={today} required /></label>
          <label>Through<select name="journalId">{journals.filter((j) => j.kind === "bank" || j.kind === "cash").map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
          <label>Outlet<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          <label>Reference<input name="ref" /></label>
          <p className="muted">The payment is applied to their oldest unpaid invoices first. Anything left over stays as credit you can apply later.</p>
        </Form>
      </div>
    </main>
  );
}
