import { catalogue } from "@modules/index";
import { listJournals } from "@modules/accounting/service";
import { listAssets } from "@modules/assets/service";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../ui/form";
import { orNotFound, userCan } from "../ui/can";
import { bookPurchaseAction, depreciateAction, disposeAction, registerAssetAction } from "./actions";

export const dynamic = "force-dynamic";

const right = { textAlign: "right" } as const;

export default async function AssetsHome() {
  const s = await requireSession();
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
      <h1>Fixed assets</h1>
      <div className="scroll"><table className="data">
        <thead><tr><th>Asset</th><th>Acquired</th><th style={right}>Cost</th><th style={right}>Per month</th><th style={right}>Depreciated</th><th style={right}>Book value</th><th /></tr></thead>
        <tbody>
          {assets.map((a) => (
            <tr key={a.id}>
              <td>{a.name} <span className="muted">{a.category}</span> {a.status === "disposed" && <span className="badge bad">disposed</span>}{!a.purchase_booked && a.status === "active" && <span className="badge">purchase not booked</span>}</td>
              <td>{a.acquired_on}</td>
              <td className="num" style={right}>{a.cost}</td><td className="num" style={right}>{a.monthly}</td><td className="num" style={right}>{a.accumulated}</td><td className="num" style={right}><strong>{a.book_value}</strong></td>
              <td>
                {canBook && a.status === "active" && !a.purchase_booked && (
                  <Form action={bookPurchaseAction} submit="Book purchase" className=""><input type="hidden" name="id" value={a.id} />
                    <select name="journalId">{journals.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></Form>
                )}
                {canDispose && a.status === "active" && a.purchase_booked && (
                  <Form action={disposeAction} submit="Dispose" className=""><input type="hidden" name="id" value={a.id} />
                    <input type="date" name="date" defaultValue={today} /><input name="proceeds" inputMode="decimal" placeholder="Proceeds" />
                    <select name="journalId">{journals.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></Form>
                )}
              </td>
            </tr>
          ))}
          {assets.length === 0 && <tr><td colSpan={7} className="muted">No assets yet.</td></tr>}
          {active.length > 0 && <tr><td><strong>Active total</strong></td><td /><td className="num" style={right}>{sum("cost").toFixed(2)}</td><td /><td className="num" style={right}>{sum("accumulated").toFixed(2)}</td><td className="num" style={right}><strong>{sum("book_value").toFixed(2)}</strong></td><td /></tr>}
        </tbody>
      </table></div>
      {canDep && (
        <>
          <h2>Book depreciation</h2>
          <div className="card" style={{ maxWidth: 480 }}>
            <Form action={depreciateAction} submit="Book depreciation">
              <label>Up to and including the month of<input type="date" name="through" defaultValue={today} /></label>
              <p className="muted">Months already booked are skipped, so it is safe to run again.</p>
            </Form>
          </div>
        </>
      )}
      {canAdd && (
        <>
          <h2>Add an asset</h2>
          <div className="card" style={{ maxWidth: 480 }}>
            <Form action={registerAssetAction} submit="Add asset">
              <label>Name<input name="name" required /></label>
              <label>Kind<select name="category"><option value="equipment">Equipment</option><option value="vehicle">Vehicle</option><option value="building">Building</option><option value="other">Other</option></select></label>
              <label>Cost<input name="cost" inputMode="decimal" required /></label>
              <label>Salvage value<input name="salvage" inputMode="decimal" defaultValue="0" /></label>
              <label>Acquired on<input name="acquiredOn" type="date" defaultValue={today} /></label>
              <label>Useful life (months)<input name="lifeMonths" inputMode="numeric" required /></label>
              <label>Outlet<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
              {canBook && <label>Book the purchase from<select name="purchaseJournalId"><option value="">Not now</option>{journals.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>}
            </Form>
          </div>
        </>
      )}
    </main>
  );
}
