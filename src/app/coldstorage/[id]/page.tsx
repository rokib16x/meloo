import Link from "next/link";
import { RecordExtras } from "../../ui/record-extras";
import { PageHeader, StatusBar } from "../../ui/page-header";
import { notFound } from "next/navigation";
import { getContract, listCharges, listRuns, listSnapshots, weightSeries } from "@modules/coldstorage/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { addChargeAction, applyAdvancesAction, billMonthAction, deleteChargeAction, updateContractAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const c = await getContract(s, id).catch(() => notFound());
  const today = new Date().toISOString().slice(0, 10);
  const from = new Date(Date.now() - 29 * 86400_000).toISOString().slice(0, 10);
  const [series, runs, charges, saved, canBill, canCharge] = await Promise.all([weightSeries(s, id, from, today), listRuns(s, id), listCharges(s, id), listSnapshots(s, id, from, today), userCan(s, "coldstorage.contract", "bill"), userCan(s, "coldstorage.charge", "create")]);
  const savedDays = new Set(saved.map((x) => x.day));
  const prev = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
  return (
    <main style={{ maxWidth: 900 }}>
      <PageHeader back={{ href: "/coldstorage", label: "Contracts" }} title={"Storage contract"} sub={<>{c.mode === "room" ? "Room rent" : c.mode === "weight" ? "By weight" : "Room rent and weight"} · since {c.start_date}{c.end_date ? ` until ${c.end_date}` : ""}</>}
        status={<StatusBar steps={[{ key: "active", label: "Active" }, { key: "ended", label: "Ended" }]} current={c.status} cancelled={undefined} />} />

      {canBill && (
        <>
          <h2>Bill a month</h2>
          <div className="card">
            <Form action={billMonthAction} submit="Draft the invoice">
              <input type="hidden" name="contractId" value={c.id} />
              <label>Month<input type="month" name="month" defaultValue={prev} required /></label>
              <label>Payment terms (days)<input name="termsDays" type="number" min={0} defaultValue={0} /></label>
              <span className="muted">Uses the weight stored each day of the month, the agreed rent and discount, and any pending extra charges.</span>
            </Form>
          </div>
        </>
      )}

      <h2>Billed so far</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>Month</th><th>Days</th><th style={{ textAlign: "right" }}>kg-days</th><th style={{ textAlign: "right" }}>Rent</th><th style={{ textAlign: "right" }}>Weight</th><th style={{ textAlign: "right" }}>Extras</th><th>Invoice</th><th /></tr></thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.id}><td>{r.period_start.slice(0, 7)}</td><td>{r.billable_days}</td><td className="num" style={{ textAlign: "right" }}>{r.kg_days}</td>
              <td className="num" style={{ textAlign: "right" }}>{r.rent_amount}</td><td className="num" style={{ textAlign: "right" }}>{r.weight_amount}</td><td className="num" style={{ textAlign: "right" }}>{r.extras_amount}</td>
              <td><Link href={`/billing/${r.invoice_id}`}>{r.invoice_number ?? "Draft"}</Link> <span className="muted">{r.invoice_status}</span></td>
              <td>{r.invoice_status === "posted" && <Form action={applyAdvancesAction} submit="Apply advances" className=""><input type="hidden" name="invoiceId" value={r.invoice_id} /></Form>}</td></tr>
          ))}
          {runs.length === 0 && <tr><td colSpan={8} className="muted">Nothing billed yet.</td></tr>}
        </tbody>
      </table></div>

      <h2>Extra charges (loading, handling...)</h2>
      <div className="scroll"><table className="data"><tbody>
        {charges.map((x) => (
          <tr key={x.id}><td>{x.charge_date}</td><td>{x.label}</td><td className="num" style={{ textAlign: "right" }}>{x.amount}</td><td><span className={`badge ${x.status === "billed" ? "ok" : "warn"}`}>{x.status}</span></td>
            <td>{canCharge && x.status === "pending" && <Form action={deleteChargeAction} submit="Remove" className=""><input type="hidden" name="id" value={x.id} /></Form>}</td></tr>
        ))}
        {charges.length === 0 && <tr><td className="muted">None.</td></tr>}
      </tbody></table></div>
      {canCharge && (
        <div className="card" style={{ maxWidth: 480, marginTop: 12 }}>
          <Form action={addChargeAction} submit="Add charge">
            <input type="hidden" name="contractId" value={c.id} />
            <label>Date<input name="date" type="date" defaultValue={today} required /></label>
            <label>What for<input name="label" required placeholder="Loading 3 pallets" /></label>
            <label>Amount<input name="amount" inputMode="decimal" required /></label>
          </Form>
        </div>
      )}

      {canBill && (
        <>
          <h2>Rates</h2>
          <div className="card" style={{ maxWidth: 480 }}>
            <Form action={updateContractAction} submit="Save">
              <input type="hidden" name="id" value={c.id} />
              <label>Monthly rent<input name="monthlyRent" defaultValue={c.monthly_rent} inputMode="decimal" /></label>
              <label>Discount on rent, %<input name="discountPct" defaultValue={c.discount_pct} inputMode="decimal" /></label>
              <label>Rate per kg per day<input name="ratePerKgDay" defaultValue={c.rate_per_kg_day} inputMode="decimal" /></label>
              <label>VAT, %<input name="taxRate" defaultValue={c.tax_rate} inputMode="decimal" /></label>
              <label>Ends<input name="endDate" type="date" defaultValue={c.end_date ?? ""} /></label>
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}><input type="checkbox" name="ended" value="yes" defaultChecked={c.status === "ended"} /> Contract ended</label>
            </Form>
          </div>
        </>
      )}

      <h2>Weight held, last 30 days</h2>
      <div className="scroll"><table className="data"><thead><tr><th>Day</th><th style={{ textAlign: "right" }}>kg at close</th><th>Saved</th></tr></thead>
        <tbody>{[...series].reverse().map((d) => <tr key={d.day}><td>{d.day}</td><td className="num" style={{ textAlign: "right" }}>{d.kg}</td><td>{savedDays.has(d.day) ? "✓" : ""}</td></tr>)}</tbody></table></div>
          <RecordExtras session={s} entity="coldstorage.contract" recordId={id} />
    </main>
  );
}
