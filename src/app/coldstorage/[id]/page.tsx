import Link from "next/link";
import { RecordExtras } from "../../ui/record-extras";
import { PageHeader, StatusBar } from "../../ui/page-header";
import { notFound } from "next/navigation";
import { getContract, listCharges, listRuns, listSnapshots, weightSeries } from "@modules/coldstorage/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { addChargeAction, applyAdvancesAction, billMonthAction, deleteChargeAction, updateContractAction } from "../actions";
import { AddDialog, RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const c = await getContract(s, id).catch(() => notFound());
  const today = new Date().toISOString().slice(0, 10);
  const from = new Date(Date.now() - 29 * 86400_000).toISOString().slice(0, 10);
  const [series, runs, charges, saved, canBill, canCharge] = await Promise.all([weightSeries(s, id, from, today), listRuns(s, id), listCharges(s, id), listSnapshots(s, id, from, today), userCan(s, "coldstorage.contract", "bill"), userCan(s, "coldstorage.charge", "create")]);
  const savedDays = new Set(saved.map((x) => x.day));
  const prev = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
  const modeLabel = c.mode === "room" ? t("Room rent") : c.mode === "weight" ? t("By weight") : t("Room rent and weight");
  return (
    <main>
      <PageHeader back={{ href: "/coldstorage", label: t("Contracts") }} title={t("Storage contract")} sub={c.end_date ? t("{mode} · since {start} until {end}", { mode: modeLabel, start: c.start_date, end: c.end_date }) : t("{mode} · since {start}", { mode: modeLabel, start: c.start_date })}
        status={<StatusBar steps={[{ key: "active", label: t("Active") }, { key: "ended", label: t("Ended") }]} current={c.status} cancelled={undefined} />} />

      {canBill && (
        <>
          <h2>{t("Bill a month")}</h2>
          <div className="card">
            <Form action={billMonthAction} submit={t("Draft the invoice")}>
              <input type="hidden" name="contractId" value={c.id} />
              <label>{t("Month")}<input type="month" name="month" defaultValue={prev} required /></label>
              <label>{t("Payment terms (days)")}<input name="termsDays" type="number" min={0} defaultValue={0} /></label>
              <span className="muted">{t("Uses the weight stored each day of the month, the agreed rent and discount, and any pending extra charges.")}</span>
            </Form>
          </div>
        </>
      )}

      <h2>{t("Billed so far")}</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Month")}</th><th>{t("Days")}</th><th style={{ textAlign: "right" }}>{t("kg-days")}</th><th style={{ textAlign: "right" }}>{t("Rent")}</th><th style={{ textAlign: "right" }}>{t("Weight")}</th><th style={{ textAlign: "right" }}>{t("Extras")}</th><th>{t("Invoice")}</th><th /></tr></thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.id}><td>{r.period_start.slice(0, 7)}</td><td>{r.billable_days}</td><td className="num" style={{ textAlign: "right" }}>{r.kg_days}</td>
              <td className="num" style={{ textAlign: "right" }}>{r.rent_amount}</td><td className="num" style={{ textAlign: "right" }}>{r.weight_amount}</td><td className="num" style={{ textAlign: "right" }}>{r.extras_amount}</td>
              <td><Link href={`/billing/${r.invoice_id}`}>{r.invoice_number ?? t("Draft")}</Link> <span className="muted">{r.invoice_status === "draft" ? t("Draft") : r.invoice_status === "posted" ? t("Posted") : r.invoice_status === "paid" ? t("Paid") : r.invoice_status === "cancelled" ? t("Cancelled") : r.invoice_status}</span></td>
              <td>{r.invoice_status === "posted" && <Form action={applyAdvancesAction} submit={t("Apply advances")} className=""><input type="hidden" name="invoiceId" value={r.invoice_id} /></Form>}</td></tr>
          ))}
          {runs.length === 0 && <tr><td colSpan={8} className="muted">{t("Nothing billed yet.")}</td></tr>}
        </tbody>
      </table></div>

      <h2>{t("Extra charges (loading, handling...)")}</h2>
      <div className="scroll"><table className="data"><tbody>
        {charges.map((x) => (
          <tr key={x.id}><td>{x.charge_date}</td><td>{x.label}</td><td className="num" style={{ textAlign: "right" }}>{x.amount}</td><td><span className={`badge ${x.status === "billed" ? "ok" : "warn"}`}>{x.status === "billed" ? t("Billed") : t("Pending")}</span></td>
            <td>{canCharge && x.status === "pending" && <RowMenu><Form action={deleteChargeAction} submit={t("Remove")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={x.id} /></Form></RowMenu>}</td></tr>
        ))}
        {charges.length === 0 && <tr><td className="muted">{t("None.")}</td></tr>}
      </tbody></table></div>
      {canCharge && (
        <AddDialog title={t("Add charge")} trigger={t("Add charge")} where="inline">
          <Form action={addChargeAction} submit={t("Add charge")}>
            <input type="hidden" name="contractId" value={c.id} />
            <label>{t("Date")}<input name="date" type="date" defaultValue={today} required /></label>
            <label>{t("What for")}<input name="label" required placeholder={t("Loading 3 pallets")} /></label>
            <label>{t("Amount")}<input name="amount" inputMode="decimal" required /></label>
          </Form>
        </AddDialog>
      )}

      {canBill && (
        <>
          <h2>{t("Rates")}</h2>
          <div className="card" style={{ maxWidth: 480 }}>
            <Form action={updateContractAction} submit={t("Save")}>
              <input type="hidden" name="id" value={c.id} />
              <label>{t("Monthly rent")}<input name="monthlyRent" defaultValue={c.monthly_rent} inputMode="decimal" /></label>
              <label>{t("Discount on rent, %")}<input name="discountPct" defaultValue={c.discount_pct} inputMode="decimal" /></label>
              <label>{t("Rate per kg per day")}<input name="ratePerKgDay" defaultValue={c.rate_per_kg_day} inputMode="decimal" /></label>
              <label>{t("VAT, %")}<input name="taxRate" defaultValue={c.tax_rate} inputMode="decimal" /></label>
              <label>{t("Ends")}<input name="endDate" type="date" defaultValue={c.end_date ?? ""} /></label>
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}><input type="checkbox" name="ended" value="yes" defaultChecked={c.status === "ended"} /> {t("Contract ended")}</label>
            </Form>
          </div>
        </>
      )}

      <h2>{t("Weight held, last 30 days")}</h2>
      <div className="scroll"><table className="data"><thead><tr><th>{t("Day")}</th><th style={{ textAlign: "right" }}>{t("kg at close")}</th><th>{t("Saved")}</th></tr></thead>
        <tbody>{[...series].reverse().map((d) => <tr key={d.day}><td>{d.day}</td><td className="num" style={{ textAlign: "right" }}>{d.kg}</td><td>{savedDays.has(d.day) ? "✓" : ""}</td></tr>)}</tbody></table></div>
          <RecordExtras session={s} entity="coldstorage.contract" recordId={id} />
    </main>
  );
}
