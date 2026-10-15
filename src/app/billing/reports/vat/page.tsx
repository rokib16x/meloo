import { vatReport } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../../../ui/can";

export const dynamic = "force-dynamic";

export default async function VatPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const now = new Date();
  const from = sp.from || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
  const to = sp.to || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  const r = await orNotFound(vatReport(s, { from, to }));
  const Table = ({ title, rows }: { title: string; rows: { rate: string; base: string; vat: string }[] }) => (
    <>
      <h2>{title}</h2>
      <div className="scroll"><table className="data"><thead><tr><th>VAT rate</th><th style={{ textAlign: "right" }}>Taxable amount</th><th style={{ textAlign: "right" }}>VAT</th></tr></thead>
        <tbody>{rows.map((x) => <tr key={x.rate}><td>{Number(x.rate)}%</td><td className="num" style={{ textAlign: "right" }}>{x.base}</td><td className="num" style={{ textAlign: "right" }}>{x.vat}</td></tr>)}{rows.length === 0 && <tr><td colSpan={3} className="muted">None</td></tr>}</tbody></table></div>
    </>
  );
  return (
    <main>
      <h1>VAT</h1>
      <form className="toolbar" action="/billing/reports/vat">
        <label>From <input type="date" name="from" defaultValue={from} /></label>
        <label>To <input type="date" name="to" defaultValue={to} /></label>
        <button className="btn ghost" type="submit">Show</button>
      </form>
      <Table title="Sales (VAT charged)" rows={r.sales} />
      <Table title="Purchases (VAT paid)" rows={r.purchases} />
      <p><strong>VAT charged {r.output_vat} − VAT paid {r.input_vat} = {r.net_payable} to pay</strong></p>
      <p className="muted">Credit notes reduce the amounts. Cancelled documents are left out.</p>
    </main>
  );
}
