import { getCashRoundingSetup, listFiscalPositions, listTaxes, listTerms, listWithholding, partyPositions } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { getCompany } from "@modules/billing/mushak";
import { cashRoundingAction, saveCompanyAction, assignPositionAction, createPositionAction, saveTaxAction, saveTaxGroupAction, saveTermAction, saveWithholdingAction, toggleTaxAction, toggleTermAction, toggleWithholdingAction } from "../actions";
import { AddDialog } from "@/app/ui/kit/dialogs";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function BillingSettings() {
  const s = await requireSession();
  const t = await getT();
  const [taxes, terms, positions, people, withholding] = await orNotFound(Promise.all([listTaxes(s, { includeInactive: true }), listTerms(s, true), listFiscalPositions(s), partyPositions(s), listWithholding(s, { includeInactive: true })]));
  const canEdit = await userCan(s, "billing.setup", "create");
  const company = await getCompany(s).catch(() => null);
  const roundingSetup = await getCashRoundingSetup(s).catch(() => ({ step: null, rule: "half_up" as const }));
  const rounding = roundingSetup.step;
  const toggle = (action: (f: FormData) => Promise<void>, id: string, on: boolean) => (
    <form action={action}><input type="hidden" name="id" value={id} /><input type="hidden" name="active" value={on ? "no" : "yes"} /><button className="btn ghost" type="submit">{on ? t("Turn off") : t("Turn on")}</button></form>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Taxes and payment terms") }]} />
      <p className="lead">{t("Invoices and bills pick from these. Turning one off hides it from new documents; old documents keep what they used.")}</p>
      {company && (
        <>
          <h2>{t("Your company")}</h2>
          <p className="muted">{t("These details are printed on VAT challans (Mushak 6.3).")}</p>
          {canEdit ? (
            <div className="card" style={{ maxWidth: 620, marginBottom: 16 }}><Form action={saveCompanyAction} submit={t("Save")}>
              <label>{t("Legal name")}<input name="legalName" defaultValue={company.legal_name ?? ""} placeholder={company.trade_name} maxLength={160} /></label>
              <label>{t("BIN (13 digits)")}<input name="bin" defaultValue={company.bin ?? ""} inputMode="numeric" maxLength={20} /></label>
              <label>{t("Address")}<input name="address" defaultValue={company.address ?? ""} maxLength={300} /></label>
              <label>{t("Phone")}<input name="phone" defaultValue={company.phone ?? ""} maxLength={40} /></label>
              <label>{t("Email")}<input name="email" type="email" defaultValue={company.email ?? ""} maxLength={200} /></label>
            </Form></div>
          ) : <p>{company.legal_name ?? company.trade_name} · BIN {company.bin ?? "—"}</p>}
        </>
      )}
      <h2 id="cash-rounding">{t("Cash rounding")}</h2>
      <p className="muted">{t("Round customer invoice totals to a step customers can pay in cash, such as 1 or 0.50. The difference shows on the invoice and is booked to the cash difference account. Leave empty to keep exact totals.")}</p>
      {canEdit ? (
        <div className="card" style={{ maxWidth: 620, marginBottom: 16 }}><Form action={cashRoundingAction} submit={t("Save")}>
          <label>{t("Round totals to")}<input name="step" inputMode="decimal" defaultValue={rounding ?? ""} placeholder={t("Not rounded")} maxLength={10} /></label>
          <label>{t("Rounding")}<select name="rule" defaultValue={roundingSetup.rule}><option value="half_up">{t("To the nearest step")}</option><option value="up">{t("Always up")}</option><option value="down">{t("Always down")}</option></select></label>
        </Form></div>
      ) : <p>{rounding ?? t("Not rounded")}</p>}
      <div className="grid">
        <div>
          <h2 id="taxes">{t("Taxes")}</h2>
          <div className="scroll"><table className="data">
            <thead><tr><th>{t("Name")}</th><th style={right}>{t("Rate")}</th><th>{t("Used for")}</th><th /></tr></thead>
            <tbody>{taxes.map((x) => <tr key={x.id}><td>{x.name} {x.is_group && <span className="badge">{t("group")}</span>} {!x.is_active && <span className="badge">{t("off")}</span>}{x.is_group && <div className="muted">{x.members.join(x.compound ? " → " : " + ")}</div>}</td><td className="num" style={right}>{Number(x.rate)}%</td><td>{x.scope === "both" ? t("Sales and purchases") : x.scope === "sales" ? t("Sales") : t("Purchases")}</td><td>{canEdit && toggle(toggleTaxAction, x.id, x.is_active)}</td></tr>)}</tbody>
          </table></div>
          {canEdit && (
            <AddDialog title={t("Add tax")} trigger={t("Add tax")} where="inline">
              <Form action={saveTaxAction} submit={t("Add tax")}>
                <label>{t("Name")}<input name="name" required placeholder="VAT 15%" /></label>
                <label>{t("Rate (%)")}<input name="rate" inputMode="decimal" required /></label>
                <label>{t("Used for")}<select name="scope"><option value="both">{t("Sales and purchases")}</option><option value="sales">{t("Sales")}</option><option value="purchase">{t("Purchases")}</option></select></label>
              </Form>
            </AddDialog>
          )}
          {canEdit && (
            <AddDialog title={t("Add tax group")} trigger={t("Add tax group")} where="inline">
              <Form action={saveTaxGroupAction} submit={t("Add tax group")}>
                <label>{t("Name")}<input name="name" required placeholder="VAT 15% + duty 5%" /></label>
                <label>{t("Used for")}<select name="scope"><option value="both">{t("Sales and purchases")}</option><option value="sales">{t("Sales")}</option><option value="purchase">{t("Purchases")}</option></select></label>
                <label>{t("Taxes in the group (in order)")}<select name="members" multiple required size={5}>{taxes.filter((x) => x.is_active && !x.is_group).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
                <label><input type="checkbox" name="compound" value="yes" /> {t("Charge each tax on the price plus the taxes before it")}</label>
              </Form>
            </AddDialog>
          )}
        </div>
        <div>
          <h2>{t("Withholding taxes")}</h2>
          <p className="muted">{t("Tax held back from a payment and paid to the authority by whoever pays. Pick it when recording a payment.")}</p>
          <div className="scroll"><table className="data">
            <thead><tr><th>{t("Name")}</th><th style={right}>{t("Rate")}</th><th>{t("Used for")}</th><th /></tr></thead>
            <tbody>{withholding.map((x) => <tr key={x.id}><td>{x.name} {!x.is_active && <span className="badge">{t("off")}</span>}</td><td className="num" style={right}>{Number(x.rate)}%</td><td>{x.scope === "both" ? t("Both ways") : x.scope === "sales" ? t("Held by customers") : t("Held from suppliers")}</td><td>{canEdit && toggle(toggleWithholdingAction, x.id, x.is_active)}</td></tr>)}</tbody>
          </table></div>
          {canEdit && (
            <AddDialog title={t("Add withholding tax")} trigger={t("Add withholding tax")} where="inline">
              <Form action={saveWithholdingAction} submit={t("Add withholding tax")}>
                <label>{t("Name")}<input name="name" required placeholder="Tax at source 5%" /></label>
                <label>{t("Rate (%)")}<input name="rate" inputMode="decimal" required /></label>
                <label>{t("Used for")}<select name="scope"><option value="purchase">{t("Held from suppliers")}</option><option value="sales">{t("Held by customers")}</option><option value="both">{t("Both ways")}</option></select></label>
              </Form>
            </AddDialog>
          )}
        </div>
        <div>
          <h2 id="payment-terms">{t("Payment terms")}</h2>
          <div className="scroll"><table className="data">
            <thead><tr><th>{t("Name")}</th><th>{t("Due")}</th><th /></tr></thead>
            <tbody>{terms.map((x) => <tr key={x.id}><td>{x.name} {!x.is_active && <span className="badge">{t("off")}</span>}</td><td>{x.lines.length ? x.lines.map((l) => `${Number(l.pct)}% · ${t("{n} days", { n: l.days })}`).join(", ") : t("{n} days", { n: x.days })}{Number(x.discount_pct) > 0 ? ` — ${t("{pct}% off within {n} days", { pct: Number(x.discount_pct), n: x.discount_days })}` : ""}</td><td>{canEdit && toggle(toggleTermAction, x.id, x.is_active)}</td></tr>)}</tbody>
          </table></div>
          {canEdit && (
            <AddDialog title={t("Add terms")} trigger={t("Add terms")} where="inline">
              <Form action={saveTermAction} submit={t("Add terms")}>
                <label>{t("Name")}<input name="name" required placeholder="Net 45" /></label>
                <label>{t("Days until due")}<input name="days" type="number" min={0} max={365} placeholder={t("or use instalments below")} /></label>
                <label>{t("Instalments (one per line: percent, then days after the invoice date)")}<textarea name="instalments" rows={3} placeholder={"30 0\n70 30"} /></label>
                <label>{t("Early-payment discount (%)")}<input name="discountPct" inputMode="decimal" placeholder="2" /></label>
                <label>{t("…if paid within (days)")}<input name="discountDays" type="number" min={0} max={365} placeholder="10" /></label>
              </Form>
            </AddDialog>
          )}
        </div>
      </div>

      <h2 id="fiscal-positions">{t("Fiscal positions")}</h2>
      <p className="lead">{t("A customer or supplier under a fiscal position gets one tax rate swapped for another on every invoice, for example 15% becomes 0% for an exporter.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Name")}</th><th>{t("Swaps")}</th><th style={right}>{t("Contacts")}</th></tr></thead>
        <tbody>
          {positions.map((p) => <tr key={p.id}><td>{p.name}</td><td>{p.mappings.map((m) => `${Number(m.from_rate)}% → ${Number(m.to_rate)}%`).join(", ")}</td><td className="num" style={right}>{p.customers}</td></tr>)}
          {positions.length === 0 && <tr><td colSpan={3} className="muted">{t("None yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="grid" style={{ marginTop: 12 }}>
          <AddDialog title={t("Add position")} trigger={t("Add position")} where="inline">
            <Form action={createPositionAction} submit={t("Add position")}>
              <label>{t("Name")}<input name="name" required placeholder="Export 0%" /></label>
              <label>{t("Rate swaps, one per line")}<textarea name="mappings" rows={3} required placeholder={"15 = 0\n5 = 0"} /></label>
            </Form>
          </AddDialog>
          {positions.length > 0 && (
            <div className="card">
              <h3>{t("Who is under which position")}</h3>
              {people.slice(0, 100).map((c) => (
                <form key={c.party_id} action={assignPositionAction} style={{ display: "flex", gap: 6, marginBottom: 6 }}>
                  <input type="hidden" name="partyId" value={c.party_id} />
                  <span style={{ flex: 1 }}>{c.party_name}</span>
                  <select name="positionId" defaultValue={c.position_id ?? ""}><option value="">{t("None")}</option>{positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                  <button className="btn ghost" type="submit">{t("Set")}</button>
                </form>
              ))}
            </div>
          )}
        </div>
      )}
    </main>
  );
}
