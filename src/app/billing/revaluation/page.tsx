import { listRevaluations } from "@modules/billing/revaluation";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { revalueAction } from "../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Revaluation() {
  const s = await requireSession();
  const t = await getT();
  const rows = await orNotFound(listRevaluations(s));
  const canRun = await userCan(s, "accounting.move", "lock");
  const lastDay = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 0)).toISOString().slice(0, 10);
  return (
    <main style={{ maxWidth: 640 }}>
      <ControlPanel crumbs={[{ label: t("Exchange revaluation") }]} />
      <p className="lead">{t("At the end of a period, bring what customers owe and suppliers are owed in foreign currencies to the closing rate. The unrealised gain or loss is booked on that day and reversed the next, so the real difference is still booked when the money moves.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("As of")}</th><th style={right}>{t("Net effect (gain +)")}</th><th>{t("Entry")}</th></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.id}><td>{r.as_of}</td><td className="num" style={right}>{r.net_effect}</td><td className="mono">{r.move_number}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={3} className="muted">{t("Never run.")}</td></tr>}
        </tbody>
      </table></div>
      {canRun && (
        <div className="card" style={{ marginTop: 16 }}>
          <Form action={revalueAction} submit={t("Revalue")}>
            <label>{t("As of (closing date)")}<input type="date" name="asOf" defaultValue={lastDay} required /></label>
            <p className="muted">{t("Set the closing rate of each currency under Accounting → Currencies first.")}</p>
          </Form>
        </div>
      )}
    </main>
  );
}
