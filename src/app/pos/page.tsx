import Link from "next/link";
import { catalogue } from "@modules/index";
import { listRegisters, listSessions, openSessionFor, registerWeek } from "@modules/pos/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../ui/form";
import { orNotFound, userCan } from "../ui/can";
import { when } from "../ui/time";
import { addRegisterAction, openShiftAction } from "./actions";
import { AddDialog } from "@/app/ui/kit/dialogs";
import { ControlPanel } from "@/app/ui/kit/control-panel";
import { SalesChart } from "./sales-chart";

export const dynamic = "force-dynamic";

/** The dashboard: one card per register, with its state, the way in, the latest shift's figures and a week of sales. */
export default async function PosHome({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const [registers, shifts, week] = await orNotFound(Promise.all([listRegisters(s), listSessions(s, { limit: 200 }), registerWeek(s).catch(() => new Map<string, number[]>())]));
  const open = new Map<string, string | undefined>();
  for (const r of registers) open.set(r.id, (await openSessionFor(s, r.id).catch(() => null))?.id);
  const canAdd = await userCan(s, "pos.register", "create");
  const outlets = canAdd ? await outletChoices(s, catalogue, "pos.register", "create") : [];
  const q = (sp.q ?? "").trim().toLowerCase();
  const shown = registers.filter((r) => !q || r.name.toLowerCase().includes(q));
  const labels = Array.from({ length: 7 }, (_, i) => new Date(Date.now() - (6 - i) * 86400000).toLocaleDateString(undefined, { day: "numeric", month: "short" }));
  const lastOf = (id: string) => shifts.find((x) => x.register_id === id);
  return (
    <main>
      <div className="cpanel">
        <div className="cp-left"><nav className="cp-crumbs"><h1>{t("Point of sale")}</h1></nav><div className="cp-actions"><span id="cp-new" className="cp-new" /></div></div>
        <div className="cp-mid">
          <form action="/pos" className="sbar-field" role="search">
            <input name="q" defaultValue={sp.q ?? ""} placeholder={t("Search registers")} aria-label={t("Search registers")} />
          </form>
        </div>
        <div className="cp-right"><span className="pager"><span>{t("{n} registers", { n: shown.length })}</span></span></div>
      </div>
      {registers.length === 0 && <p className="note">{t("No registers yet.")}{canAdd ? " " + t("Use New to add the first one.") : " " + t("Ask a manager to add one.")}</p>}
      <div className="regs">
        {shown.map((r) => {
          const shiftId = open.get(r.id);
          const last = lastOf(r.id);
          const values = week.get(r.id) ?? Array(7).fill(0);
          return (
            <article className="regcard" key={r.id}>
              <header>
                <h3>{r.name}</h3>
                <span className={`badge ${shiftId ? "ok" : ""}`}>{shiftId ? t("Shift open") : t("Closed")}</span>
              </header>
              <div className="regcard-body">
                <div className="regcard-actions">
                  {shiftId ? (
                    <>
                      <Link className="btn" href={`/pos/register/${r.id}`}>{t("Continue selling")}</Link>
                      <Link className="btn ghost" href={`/pos/shifts/${shiftId}`}>{t("Shift")}</Link>
                    </>
                  ) : (
                    <AddDialog title={t("Opening control")} trigger={t("Open register")} where="inline">
                      <Form action={openShiftAction} submit={t("Open register")}>
                        <input type="hidden" name="registerId" value={r.id} />
                        <label>{t("Cash in the drawer")}<input name="openingCash" inputMode="decimal" defaultValue="0" /></label>
                        <label>{t("Opening note")}<textarea name="note" rows={2} maxLength={500} placeholder={t("Add an opening note…")} /></label>
                      </Form>
                    </AddDialog>
                  )}
                </div>
                {last ? (
                  <dl className="regcard-facts">
                    <div><dt>{shiftId ? t("Opened") : t("Last shift")}</dt><dd>{when(last.opened_at)}</dd></div>
                    <div><dt>{t("Opening")}</dt><dd className="num">{last.opening_cash}</dd></div>
                    <div><dt>{t("Sold")}</dt><dd className="num">{last.sales_total}</dd></div>
                    {last.counted_cash != null && <div><dt>{t("Counted")}</dt><dd className="num">{last.counted_cash}</dd></div>}
                  </dl>
                ) : <p className="muted">{t("No shifts yet.")}</p>}
              </div>
              <SalesChart values={values} labels={labels} title={t("Sales last 7 days")} />
            </article>
          );
        })}
      </div>

      {canAdd && (
        <AddDialog title={t("Add register")} trigger={t("New")} where="top">
          <Form action={addRegisterAction} submit={t("Add register")}>
            <label>{t("Name")}<input name="name" required placeholder={t("Till 1")} /></label>
            <label>{t("Outlet")}<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            <label>{t("Default VAT %")}<input name="defaultTaxRate" inputMode="decimal" defaultValue="0" /></label>
          </Form>
        </AddDialog>
      )}
    </main>
  );
}
