import { listMoves } from "@modules/inventory/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { reverseAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function HistoryPage() {
  const s = await requireSession();
  const [moves, canReverse] = await orNotFound(Promise.all([listMoves(s, { limit: 100 }), userCan(s, "inventory.move", "reverse")]));
  const fmt = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
  return (
    <main>
      <h1>Movement history</h1>
      <p className="lead">Every change in stock, newest first. Entries are never edited; mistakes are fixed with a reversal. Times are UTC.</p>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>When</th><th>Product</th><th>Batch</th><th>From → To</th><th style={{ textAlign: "right" }}>Qty</th><th>By</th><th /></tr></thead>
          <tbody>
            {moves.map((m) => (
              <tr key={m.id}>
                <td>{fmt.format(new Date(m.moved_at))}</td>
                <td>{m.product_name}</td>
                <td className="mono">{m.lot_code}</td>
                <td>{m.from_name} → {m.to_name} {m.reverses_move_id && <span className="chip">Reversal</span>}</td>
                <td className="num" style={{ textAlign: "right" }}>{Number(m.qty)}</td>
                <td>{m.who}</td>
                <td>
                  {canReverse && !m.reverses_move_id && (
                    <Form action={reverseAction} submit="Reverse" className="">
                      <input type="hidden" name="id" value={m.id} />
                    </Form>
                  )}
                </td>
              </tr>
            ))}
            {moves.length === 0 && <tr><td colSpan={7} className="muted">No movements yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}
