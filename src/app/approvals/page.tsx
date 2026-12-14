import Link from "next/link";
import { getT } from "@/i18n/server";
import { GUARDED, listRequests } from "@modules/approvals/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../ui/form";
import { when } from "../ui/time";
import { cancelAction, decideAction } from "./actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;
const TONE = { pending: "warn", approved: "ok", rejected: "bad", cancelled: "", consumed: "info" } as const;

export default async function Requests() {
  const s = await requireSession();
  const t = await getT();
  const LABEL = { pending: t("waiting"), approved: t("approved"), rejected: t("turned down"), cancelled: t("withdrawn"), consumed: t("approved and used") } as const;
  const all = await listRequests(s);
  const toDecide = all.filter((r) => r.can_decide);
  const link = (r: (typeof all)[number]) => GUARDED.find((g) => g.entity === r.entity)?.route(r.record_id);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Approvals") }]} />
      {toDecide.length > 0 && (
        <>
          <h2>{t("Waiting for you")}</h2>
          <div className="grid">
            {toDecide.map((r) => (
              <section className="card" key={r.id}>
                <h3>{link(r) ? <Link href={link(r)!}>{r.summary}</Link> : r.summary}</h3>
                <p className="num big-number">{Number(r.amount).toLocaleString("en")}</p>
                <p className="muted">{t("{label} · asked by {name} · {when}", { label: t(GUARDED.find((g) => g.entity === r.entity && g.action === r.action)?.label ?? r.action ?? ""), name: r.requester ?? "", when: when(r.requested_at) })}</p>
                <Form action={decideAction} submit={t("Approve")}>
                  <input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="approve" />
                  <label>{t("Note (optional)")}<input name="note" /></label>
                </Form>
                <Form action={decideAction} submit={t("Turn down")}>
                  <input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="reject" />
                  <label>{t("Why? (required)")}<input name="note" /></label>
                </Form>
              </section>
            ))}
          </div>
        </>
      )}
      <h2>{t("All requests")}</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Request")}</th><th>{t("Asked by")}</th><th>{t("When")}</th><th style={right}>{t("Amount")}</th><th>{t("Status")}</th><th /></tr></thead>
        <tbody>
          {all.map((r) => (
            <tr key={r.id}>
              <td>{link(r) ? <Link href={link(r)!}>{r.summary}</Link> : r.summary}</td><td>{r.requester}</td><td>{when(r.requested_at)}</td><td className="num" style={right}>{Number(r.amount).toLocaleString("en")}</td>
              <td><span className={`badge ${TONE[r.status]}`}>{LABEL[r.status]}</span>{r.decider && <span className="muted"> {t("by {name}", { name: r.decider ?? "" })}</span>}{r.note && <div className="muted">“{r.note}”</div>}</td>
              <td>{r.status === "pending" && r.requested_by === s.userId && <Form action={cancelAction} submit={t("Withdraw")} className=""><input type="hidden" name="id" value={r.id} /></Form>}</td>
            </tr>
          ))}
          {all.length === 0 && <tr><td colSpan={6} className="muted">{t("Nothing here. When an action needs a second pair of eyes, it shows up here.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
