import Link from "next/link";
import { GUARDED, listRequests } from "@modules/approvals/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../ui/form";
import { when } from "../ui/time";
import { cancelAction, decideAction } from "./actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;
const TONE = { pending: "warn", approved: "ok", rejected: "bad", cancelled: "", consumed: "info" } as const;
const LABEL = { pending: "waiting", approved: "approved", rejected: "turned down", cancelled: "withdrawn", consumed: "approved and used" } as const;

export default async function Requests() {
  const s = await requireSession();
  const all = await listRequests(s);
  const toDecide = all.filter((r) => r.can_decide);
  const link = (r: (typeof all)[number]) => GUARDED.find((g) => g.entity === r.entity)?.route(r.record_id);
  return (
    <main>
      <h1>Approvals</h1>
      {toDecide.length > 0 && (
        <>
          <h2>Waiting for you</h2>
          <div className="grid">
            {toDecide.map((r) => (
              <section className="card" key={r.id}>
                <h3>{link(r) ? <Link href={link(r)!}>{r.summary}</Link> : r.summary}</h3>
                <p className="num big-number">{Number(r.amount).toLocaleString("en")}</p>
                <p className="muted">{GUARDED.find((g) => g.entity === r.entity && g.action === r.action)?.label ?? r.action} · asked by {r.requester} · {when(r.requested_at)}</p>
                <Form action={decideAction} submit="Approve">
                  <input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="approve" />
                  <label>Note (optional)<input name="note" /></label>
                </Form>
                <Form action={decideAction} submit="Turn down">
                  <input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="reject" />
                  <label>Why? (required)<input name="note" /></label>
                </Form>
              </section>
            ))}
          </div>
        </>
      )}
      <h2>All requests</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>Request</th><th>Asked by</th><th>When</th><th style={right}>Amount</th><th>Status</th><th /></tr></thead>
        <tbody>
          {all.map((r) => (
            <tr key={r.id}>
              <td>{link(r) ? <Link href={link(r)!}>{r.summary}</Link> : r.summary}</td><td>{r.requester}</td><td>{when(r.requested_at)}</td><td className="num" style={right}>{Number(r.amount).toLocaleString("en")}</td>
              <td><span className={`badge ${TONE[r.status]}`}>{LABEL[r.status]}</span>{r.decider && <span className="muted"> by {r.decider}</span>}{r.note && <div className="muted">“{r.note}”</div>}</td>
              <td>{r.status === "pending" && r.requested_by === s.userId && <Form action={cancelAction} submit="Withdraw" className=""><input type="hidden" name="id" value={r.id} /></Form>}</td>
            </tr>
          ))}
          {all.length === 0 && <tr><td colSpan={6} className="muted">Nothing here. When an action needs a second pair of eyes, it shows up here.</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
