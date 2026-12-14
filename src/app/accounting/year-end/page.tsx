import { listYearCloses } from "@modules/accounting/extras";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { closeYearAction } from "../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function YearEnd() {
  const s = await requireSession();
  const t = await getT();
  const closes = await orNotFound(listYearCloses(s));
  const canClose = await userCan(s, "accounting.move", "lock");
  const next = closes[0] ? `${Number(closes[0].year_end.slice(0, 4)) + 1}${closes[0].year_end.slice(4)}` : `${new Date().getFullYear() - 1}-12-31`;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Year-end closing") }]} />
      <p className="lead">{t("Closing a year posts one entry on its last day that zeroes income and expenses and moves the profit into retained earnings. Reports still show the year as it was. Years close in order, once each.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Year ended")}</th><th>{t("Entry")}</th><th style={right}>{t("Profit")}</th><th>{t("Closed")}</th></tr></thead>
        <tbody>
          {closes.map((c) => <tr key={c.id}><td>{c.year_end}</td><td className="mono">{c.move_number ?? t("none needed")}</td><td className="num" style={right}>{c.profit}</td><td>{c.closed_at.slice(0, 10)}</td></tr>)}
          {closes.length === 0 && <tr><td colSpan={4} className="muted">{t("No year closed yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canClose && (
        <div className="card" style={{ maxWidth: 440, marginTop: 16 }}>
          <h3>{t("Close a year")}</h3>
          <Form action={closeYearAction} submit={t("Close the year")}>
            <label>{t("Last day of the year")}<input type="date" name="yearEnd" defaultValue={next} required /></label>
            <label className="checks"><span><input type="checkbox" name="lockBooks" defaultChecked /> {t("Also lock the books up to that day")}</span></label>
          </Form>
        </div>
      )}
    </main>
  );
}
