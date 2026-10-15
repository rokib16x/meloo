import Link from "next/link";
import { listLcs } from "@modules/landed_cost/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../ui/form";
import { orNotFound, userCan } from "../ui/can";
import { settleLcAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function LcPage() {
  const s = await requireSession();
  const lcs = await orNotFound(listLcs(s));
  const [canOpen, canSettle] = await Promise.all([userCan(s, "landed_cost.lc", "open"), userCan(s, "landed_cost.lc", "settle")]);
  return (
    <main>
      <h1>Letters of credit</h1>
      {canOpen && <p><Link className="btn" href="/imports/lc/new">Open an LC</Link></p>}
      <div className="scroll">
        <table className="data">
          <thead><tr><th>LC no.</th><th>Bank</th><th>Order</th><th>Opened</th><th style={{ textAlign: "right" }}>Amount</th><th style={{ textAlign: "right" }}>Margin</th><th>Status</th><th /></tr></thead>
          <tbody>
            {lcs.map((l) => (
              <tr key={l.id}>
                <td>{l.lc_no}</td><td>{l.bank_name}</td><td>{l.po_number}</td><td>{l.opened_on}</td>
                <td className="num" style={{ textAlign: "right" }}>{l.lc_amount}</td><td className="num" style={{ textAlign: "right" }}>{l.margin_amount}</td>
                <td><span className={`badge ${l.status === "open" ? "warn" : "ok"}`}>{l.status}</span></td>
                <td>{canSettle && l.status === "open" && <Form action={settleLcAction} submit="Settle" className=""><input type="hidden" name="id" value={l.id} /></Form>}</td>
              </tr>
            ))}
            {lcs.length === 0 && <tr><td colSpan={8} className="muted">No letters of credit yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}
