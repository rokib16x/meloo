import { listCurrencies } from "@modules/accounting/currency";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { addCurrencyAction, setRateAction, toggleCurrencyAction } from "../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Currencies() {
  const s = await requireSession();
  const t = await getT();
  const rows = await orNotFound(listCurrencies(s));
  const canEdit = await userCan(s, "accounting.currency", "create");
  const today = new Date().toISOString().slice(0, 10);
  const foreign = rows.filter((r) => !r.is_base && r.is_active);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Currencies") }]} />
      <p className="lead">{t("Your books are kept in {code}. An invoice or payment in another currency is converted at that day's rate (or the latest rate before it). When a payment settles an invoice at a different rate, the difference is booked as an exchange gain or loss.", { code: rows.find((r) => r.is_base)?.code ?? "" })}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Currency")}</th><th style={right}>{t("Latest rate")}</th><th>{t("As of")}</th><th /></tr></thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.code}>
              <td><span className="mono">{c.code}</span> {c.name} {c.is_base && <span className="badge info">{t("base")}</span>} {!c.is_active && <span className="badge">{t("off")}</span>}</td>
              <td className="num" style={right}>{c.is_base ? "1" : c.latest_rate ? Number(c.latest_rate) : <span className="muted">{t("none yet")}</span>}</td>
              <td>{c.latest_date}</td>
              <td>{canEdit && !c.is_base && <form action={toggleCurrencyAction}><input type="hidden" name="code" value={c.code} /><input type="hidden" name="active" value={c.is_active ? "no" : "yes"} /><button className="btn ghost" type="submit">{c.is_active ? t("Turn off") : t("Turn on")}</button></form>}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="grid" style={{ marginTop: 16 }}>
          <div className="card">
            <h3>{t("Add a currency")}</h3>
            <Form action={addCurrencyAction} submit={t("Add")}>
              <label>{t("Code")}<input name="code" maxLength={3} required placeholder="USD" /></label>
              <label>{t("Name")}<input name="name" required placeholder="US dollar" /></label>
              <label>{t("Symbol")}<input name="symbol" maxLength={5} placeholder="$" /></label>
            </Form>
          </div>
          {foreign.length > 0 && (
            <div className="card">
              <h3>{t("Set a rate")}</h3>
              <Form action={setRateAction} submit={t("Save rate")}>
                <label>{t("Currency")}<select name="code">{foreign.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}</select></label>
                <label>{t("Date")}<input type="date" name="date" defaultValue={today} required /></label>
                <label>{t("One unit is worth (in {code})", { code: rows.find((r) => r.is_base)?.code ?? "" })}<input name="rate" inputMode="decimal" required /></label>
              </Form>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
