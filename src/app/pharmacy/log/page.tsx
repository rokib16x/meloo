import Link from "next/link";
import { dispensingRegister } from "@modules/pharmacy/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../../ui/can";
import { when } from "../../ui/time";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Log({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; controlled?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const today = new Date().toISOString().slice(0, 10);
  const from = sp.from || today.slice(0, 8) + "01";
  const to = sp.to || today;
  const rows = await orNotFound(dispensingRegister(s, { from, to, controlledOnly: sp.controlled === "1" }));
  return (
    <main>
      <h1>Dispensing log</h1>
      <form className="toolbar" action="/pharmacy/log">
        <label>From <input type="date" name="from" defaultValue={from} /></label>
        <label>To <input type="date" name="to" defaultValue={to} /></label>
        <label className="checks"><span><input type="checkbox" name="controlled" value="1" defaultChecked={sp.controlled === "1"} /> Controlled only</span></label>
        <button className="btn ghost" type="submit">Show</button>
      </form>
      <div className="scroll"><table className="data">
        <thead><tr><th>When</th><th>Prescription</th><th>Patient</th><th>Prescriber</th><th>Medicine</th><th style={right}>Qty</th><th>Batch</th><th>Handed over by</th><th>Receipt</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}><td>{when(r.dispensed_at)}</td><td>{r.rx_number}</td><td>{r.patient_name}</td><td>{r.prescriber_name}{r.prescriber_reg ? ` (${r.prescriber_reg})` : ""}</td>
              <td>{r.product_name} {r.schedule === "controlled" && <span className="badge warn">controlled</span>}</td><td className="num" style={right}>{Number(r.qty)}</td><td>{r.batches}</td><td>{r.pharmacist}</td><td>{r.receipt}</td></tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={9} className="muted">Nothing dispensed in this period.</td></tr>}
        </tbody>
      </table></div>
      <p className="muted">A refund shows as a negative quantity. <Link href="/inventory/expiry">Batches near expiry</Link> are in Inventory.</p>
    </main>
  );
}
