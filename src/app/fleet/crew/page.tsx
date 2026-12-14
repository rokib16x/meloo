import { catalogue } from "@modules/index";
import { listJournals } from "@modules/accounting/service";
import { crewBalances } from "@modules/fleet/service";
import { listParties } from "@modules/contacts/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { advanceAction, payCrewAction } from "../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function CrewPage() {
  const s = await requireSession();
  const t = await getT();
  const bals = await orNotFound(crewBalances(s));
  const canPay = await userCan(s, "fleet.advance", "pay_crew");
  const [{ rows: people }, journals, outlets] = canPay ? await Promise.all([listParties(s, { pageSize: 500 }), listJournals(s), outletChoices(s, catalogue, "fleet.advance", "create")]) : [{ rows: [] }, [], []];
  const today = new Date().toISOString().slice(0, 10);
  const money = journals.filter((j) => j.kind === "cash" || j.kind === "bank");
  const fields = (
    <>
      <label>{t("Person")}<select name="partyId">{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label>{t("Amount")}<input name="amount" inputMode="decimal" required /></label>
      <label>{t("Date")}<input name="date" type="date" defaultValue={today} required /></label>
      <label>{t("Through")}<select name="journalId">{money.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
      <label>{t("Outlet")}<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
    </>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Crew pay") }]} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Person")}</th><th style={{ textAlign: "right" }}>{t("Owed for trips")}</th><th style={{ textAlign: "right" }}>{t("Advance not yet deducted")}</th></tr></thead>
        <tbody>{bals.map((b) => <tr key={b.party_id}><td>{b.person}</td><td className="num" style={{ textAlign: "right" }}>{b.owed}</td><td className="num" style={{ textAlign: "right" }}>{b.advance}</td></tr>)}
          {bals.length === 0 && <tr><td colSpan={3} className="muted">{t("No crew pay yet.")}</td></tr>}</tbody>
      </table></div>
      {canPay && (
        <div className="grid" style={{ marginTop: 16 }}>
          <div className="card"><h3>{t("Pay what is owed")}</h3><Form action={payCrewAction} submit={t("Record payment")}>{fields}</Form></div>
          <div className="card"><h3>{t("Give an advance")}</h3><Form action={advanceAction} submit={t("Record advance")}>{fields}<label>{t("Note")}<input name="note" /></label></Form></div>
        </div>
      )}
    </main>
  );
}
