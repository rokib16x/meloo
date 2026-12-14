import { listParties } from "@modules/contacts/service";
import { getLoyaltySetting, loyaltyBalances } from "@modules/retail/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { adjustLoyaltyAction, saveLoyaltyAction } from "../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Loyalty() {
  const s = await requireSession();
  const t = await getT();
  const [set, balances] = await orNotFound(Promise.all([getLoyaltySetting(s), loyaltyBalances(s)]));
  const canEdit = await userCan(s, "retail.loyalty", "write");
  const customers = canEdit ? (await listParties(s, { role: "customer", pageSize: 500 }).catch(() => ({ rows: [] }))).rows : [];
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Loyalty") }]} />
      <p className="lead">{t("Customers earn points on every sale made with their name on it. A refund takes the points back. Spend points by giving a discount at the till, then record it here.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Customer")}</th><th style={right}>{t("Points")}</th><th style={right}>{t("Worth")}</th></tr></thead>
        <tbody>
          {balances.map((b) => <tr key={b.party_id}><td>{b.name}</td><td className="num" style={right}>{b.points}</td><td className="num" style={right}>{b.value}</td></tr>)}
          {balances.length === 0 && <tr><td colSpan={3} className="muted">{t("No points yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="grid" style={{ marginTop: 16 }}>
          <div className="card">
            <h3>{t("Rules")}</h3>
            <Form action={saveLoyaltyAction} submit={t("Save")}>
              <label className="checks"><span><input type="checkbox" name="enabled" defaultChecked={set.enabled} /> {t("Give points on sales")}</span></label>
              <label>{t("Spend this much for one point")}<input name="spendPerPoint" inputMode="decimal" defaultValue={Number(set.spend_per_point)} /></label>
              <label>{t("One point is worth")}<input name="pointValue" inputMode="decimal" defaultValue={Number(set.point_value)} /></label>
            </Form>
          </div>
          <div className="card">
            <h3>{t("Spend or correct points")}</h3>
            <Form action={adjustLoyaltyAction} submit={t("Record")}>
              <label>{t("Customer")}<select name="partyId">{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              <label>{t("Type")}<select name="reason"><option value="redeem">{t("Spend points (discount given)")}</option><option value="adjust">{t("Correction (use a minus to remove)")}</option></select></label>
              <label>{t("Points")}<input name="points" inputMode="numeric" required /></label>
              <label>{t("Note")}<input name="note" /></label>
            </Form>
          </div>
        </div>
      )}
    </main>
  );
}
