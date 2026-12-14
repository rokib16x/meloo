import Link from "next/link";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { activeCurrencies } from "@modules/accounting/currency";
import { listJournals } from "@modules/accounting/service";
import { listParties } from "@modules/contacts/service";
import { listWithholding } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { registerPaymentAction } from "../../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function NewPayment({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { kind } = await searchParams;
  const s = await requireSession();
  const t = await getT();
  if (!(await userCan(s, "billing.payment", "pay"))) notFound();
  const [{ rows: parties }, journals, outlets, currencies, withholding] = await Promise.all([listParties(s, { pageSize: 500 }), listJournals(s), outletChoices(s, catalogue, "billing.payment", "create"), activeCurrencies(s).catch(() => []), listWithholding(s).catch(() => [])]);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <main style={{ maxWidth: 520 }}>
      <nav className="crumbs" aria-label={t("Breadcrumb")}><Link href="/billing/payments">← {t("Payments")}</Link></nav>
      <ControlPanel crumbs={[{ label: t("Record a payment") }]} />
      <div className="card">
        <Form action={registerPaymentAction} submit={t("Record payment")}>
          <input type="hidden" name="after" value="/billing/payments" />
          <input type="hidden" name="autoApply" value="yes" />
          <label>{t("Direction")}<select name="kind" defaultValue={kind === "out" ? "out" : "in"}><option value="in">{t("Money received from a customer")}</option><option value="out">{t("Money paid to a supplier")}</option></select></label>
          <label>{t("Customer or supplier")}<select name="partyId">{parties.map((p) => <option key={p.id} value={p.id}>{p.name}{p.is_customer ? ` (${t("customer")})` : ""}{p.is_supplier ? ` (${t("supplier")})` : ""}</option>)}</select></label>
          <label>{t("Amount")}<input name="amount" inputMode="decimal" required /></label>
          {currencies.length > 1 && (
            <>
              <label>{t("Currency")}<select name="currency">{currencies.map((c) => <option key={c.code} value={c.is_base ? "" : c.code}>{c.code} · {c.name}</option>)}</select></label>
              <label>{t("Exchange rate")}<input name="fxRate" inputMode="decimal" placeholder={t("Leave empty to use the rate of the day")} /></label>
            </>
          )}
          <label>{t("Date")}<input name="date" type="date" defaultValue={today} required /></label>
          <label>{t("Through")}<select name="journalId">{journals.filter((j) => j.kind === "bank" || j.kind === "cash").map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
          <label>{t("Method")}<select name="method" defaultValue="transfer"><option value="">—</option><option value="transfer">{t("Bank transfer")}</option><option value="cheque">{t("Cheque")}</option><option value="cash">{t("Cash")}</option><option value="card">{t("Card")}</option><option value="online">{t("Online")}</option></select></label>
          <label>{t("Cheque number (for cheques)")}<input name="chequeNumber" maxLength={40} /></label>
          <label>{t("Outlet")}<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          {withholding.length > 0 && <label>{t("Tax held back (optional)")}<select name="withholdingCategoryId"><option value="">—</option>{withholding.map((w) => <option key={w.id} value={w.id}>{w.name} ({Number(w.rate)}%)</option>)}</select></label>}
          <label>{t("Reference")}<input name="ref" /></label>
          <p className="muted">{t("The payment is applied to their oldest unpaid invoices first. Anything left over stays as credit you can apply later.")}</p>
          <p className="muted">{t("Not ready to book it? Save it as a draft: it gets its number and goes into the books when it is posted from the payments list.")}</p>
          <button className="btn ghost" type="submit" name="draft" value="1">{t("Save as draft")}</button>
        </Form>
      </div>
    </main>
  );
}
