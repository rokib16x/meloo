import { catalogue } from "@modules/index";
import { listJournals } from "@modules/accounting/service";
import { listAssets } from "@modules/assets/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../ui/form";
import { orNotFound, userCan } from "../ui/can";
import { bookPurchaseAction, depreciateAction, disposeAction, registerAssetAction } from "./actions";
import { AddDialog } from "@/app/ui/kit/dialogs";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

const right = { textAlign: "right" } as const;

export default async function AssetsHome() {
  const s = await requireSession();
  const t = await getT();
  const assets = await orNotFound(listAssets(s));
  const canAdd = await userCan(s, "assets.asset", "create");
  const canDep = await userCan(s, "assets.asset", "depreciate");
  const canBook = await userCan(s, "assets.asset", "book_purchase");
  const canDispose = await userCan(s, "assets.asset", "dispose");
  const outlets = canAdd ? await outletChoices(s, catalogue, "assets.asset", "create") : [];
  const journals = canBook || canDispose ? (await listJournals(s)).filter((j) => j.kind === "bank" || j.kind === "cash") : [];
  const today = new Date().toISOString().slice(0, 10);
  const active = assets.filter((a) => a.status === "active");
  const sum = (k: "cost" | "accumulated" | "book_value") => active.reduce((n, a) => n + Math.round(Number(a[k]) * 100), 0) / 100;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Fixed assets") }]} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Asset")}</th><th>{t("Acquired")}</th><th style={right}>{t("Cost")}</th><th style={right}>{t("Per month")}</th><th style={right}>{t("Depreciated")}</th><th style={right}>{t("Book value")}</th><th /></tr></thead>
        <tbody>
          {assets.map((a) => (
            <tr key={a.id}>
              <td>{a.name} <span className="muted">{a.category}</span> {a.status === "disposed" && <span className="badge bad">{t("disposed")}</span>}{!a.purchase_booked && a.status === "active" && <span className="badge">{t("purchase not booked")}</span>}</td>
              <td>{a.acquired_on}</td>
              <td className="num" style={right}>{a.cost}</td><td className="num" style={right}>{a.monthly}</td><td className="num" style={right}>{a.accumulated}</td><td className="num" style={right}><strong>{a.book_value}</strong></td>
              <td>
                {canBook && a.status === "active" && !a.purchase_booked && (
                  <Form action={bookPurchaseAction} submit={t("Book purchase")} className=""><input type="hidden" name="id" value={a.id} />
                    <select name="journalId">{journals.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></Form>
                )}
                {canDispose && a.status === "active" && a.purchase_booked && (
                  <Form action={disposeAction} submit={t("Dispose")} className=""><input type="hidden" name="id" value={a.id} />
                    <input type="date" name="date" defaultValue={today} /><input name="proceeds" inputMode="decimal" placeholder={t("Proceeds")} />
                    <select name="journalId">{journals.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></Form>
                )}
              </td>
            </tr>
          ))}
          {assets.length === 0 && <tr><td colSpan={7} className="muted">{t("No assets yet.")}</td></tr>}
          {active.length > 0 && <tr><td><strong>{t("Active total")}</strong></td><td /><td className="num" style={right}>{sum("cost").toFixed(2)}</td><td /><td className="num" style={right}>{sum("accumulated").toFixed(2)}</td><td className="num" style={right}><strong>{sum("book_value").toFixed(2)}</strong></td><td /></tr>}
        </tbody>
      </table></div>
      {canDep && (
        <>
          <h2>{t("Book depreciation")}</h2>
          <div className="card" style={{ maxWidth: 480 }}>
            <Form action={depreciateAction} submit={t("Book depreciation")}>
              <label>{t("Up to and including the month of")}<input type="date" name="through" defaultValue={today} /></label>
              <p className="muted">{t("Months already booked are skipped, so it is safe to run again.")}</p>
            </Form>
          </div>
        </>
      )}
      {canAdd && (
        <>
          <h2>{t("Add an asset")}</h2>
          <AddDialog title={t("Add asset")} trigger={t("New")} where="top">
            <Form action={registerAssetAction} submit={t("Add asset")}>
              <label>{t("Name")}<input name="name" required /></label>
              <label>{t("Kind")}<select name="category"><option value="equipment">{t("Equipment")}</option><option value="vehicle">{t("Vehicle")}</option><option value="building">{t("Building")}</option><option value="other">{t("Other")}</option></select></label>
              <label>{t("Cost")}<input name="cost" inputMode="decimal" required /></label>
              <label>{t("Salvage value")}<input name="salvage" inputMode="decimal" defaultValue="0" /></label>
              <label>{t("Acquired on")}<input name="acquiredOn" type="date" defaultValue={today} /></label>
              <label>{t("Useful life (months)")}<input name="lifeMonths" inputMode="numeric" required /></label>
              <label>{t("Outlet")}<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
              {canBook && <label>{t("Book the purchase from")}<select name="purchaseJournalId"><option value="">{t("Not now")}</option>{journals.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>}
            </Form>
          </AddDialog>
        </>
      )}
    </main>
  );
}
