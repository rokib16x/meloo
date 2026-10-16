import { targetProgress } from "@modules/sales/targets";
import { listUsers } from "@/platform/identity/admin";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { setTargetAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function TargetsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : new Date().toISOString().slice(0, 7);
  const [rows, canSet] = await orNotFound(Promise.all([targetProgress(s, month), userCan(s, "sales.order", "targets")]));
  const users = canSet ? (await listUsers(s).catch(() => [])).filter((u) => u.isActive) : [];
  return (
    <main style={{ maxWidth: 900 }}>
      <ControlPanel crumbs={[{ label: t("Sales"), href: "/sales" }, { label: t("Targets") }]} />
      <form className="toolbar" method="get"><label className="inline">{t("Month")} <input type="month" name="month" defaultValue={month} /></label><button className="btn" type="submit">{t("Show")}</button></form>
      <p className="muted">{t("Achieved is the total of orders confirmed in the month.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Salesperson")}</th><th className="num">{t("Target")}</th><th className="num">{t("Achieved")}</th><th className="num">{t("Orders")}</th><th>{t("Progress")}</th><th className="num">{t("Still to go")}</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.user_id}><td>{r.user_name}</td><td className="num">{r.target ?? "—"}</td><td className="num">{r.achieved}</td><td className="num">{r.orders}</td>
              <td>{r.percent === null ? "" : <div className="bars"><div className="brow"><span className="bar" style={{ width: `${Math.min(Number(r.percent), 100)}%` }} /><span className="num">{r.percent}%</span></div></div>}</td><td className="num">{r.remaining ?? ""}</td></tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">{t("No targets or sales this month.")}</td></tr>}
        </tbody>
      </table></div>
      {canSet && (
        <div className="card" style={{ maxWidth: 480, marginTop: 16 }}><h3>{t("Set a target")}</h3>
          <Form action={setTargetAction} submit={t("Save")}>
            <label>{t("Salesperson")}<select name="userId">{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
            <label>{t("Month")}<input type="month" name="month" defaultValue={month} required /></label>
            <label>{t("Target (empty to remove)")}<input name="amount" inputMode="decimal" /></label>
          </Form>
        </div>
      )}
    </main>
  );
}
