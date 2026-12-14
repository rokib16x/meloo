import { listAccounts, listDimensions } from "@modules/accounting/service";
import { listAnalyticModels } from "@modules/accounting/analytic";
import { listProductModels } from "@modules/billing/analytic";
import { listProducts } from "@modules/catalog/service";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "@/app/ui/kit/control-panel";
import { AddDialog } from "@/app/ui/kit/dialogs";
import { TagSplitField } from "@/app/ui/kit/tag-split";
import { saveAnalyticModelAction, saveProductModelAction, setAnalyticModelActiveAction, setProductModelActiveAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function AnalyticModelsPage() {
  const s = await requireSession();
  const t = await getT();
  const [models, dimensions, accounts, canConfigure] = await Promise.all([
    orNotFound(listAnalyticModels(s)),
    orNotFound(listDimensions(s)),
    orNotFound(listAccounts(s)),
    userCan(s, "accounting.account", "configure"),
  ]);
  const parties = canConfigure ? (await listParties(s, { pageSize: 500 }).catch(() => ({ rows: [] }))).rows : [];
  // Product models come with invoicing; without it there are no product lines to match.
  const productModels = await listProductModels(s).catch(() => null);
  const products = productModels && canConfigure ? (await listProducts(s, { pageSize: 500 }).catch(() => ({ rows: [] }))).rows : [];
  const pl = accounts.filter((a) => (a.type === "income" || a.type === "expense") && a.is_active);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Distribution models") }]} />
      <p className="lead">{t("Tag lines automatically. A model shares every income or expense line booked to an account, or for a customer or supplier, across tags of one category. It fills only lines that have no tag in that category, and applies to lines written from now on.")}</p>
      {canConfigure && dimensions.map((d) => (
        <AddDialog key={d.id} title={t("New model for {name}", { name: d.name })} trigger={dimensions.length > 1 ? t("New model for {name}", { name: d.name }) : t("New")} where={dimensions.length > 1 ? "inline" : "top"} tone={dimensions.length > 1 ? "ghost" : undefined}>
          <Form action={saveAnalyticModelAction} submit={t("Add model")}>
            <div className="stack">
              <input type="hidden" name="dimensionId" value={d.id} />
              <label>{t("Account")}<select name="accountId" defaultValue=""><option value="">{t("Any account")}</option>{pl.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></label>
              <label>{t("Customer or supplier")}<select name="partyId" defaultValue=""><option value="">{t("Anyone")}</option>{parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
              <TagSplitField splitOnly label={t("Share between")} dimension={{ id: d.id, name: d.name, values: d.values.filter((v) => v.is_active) }} />
            </div>
          </Form>
        </AddDialog>
      ))}
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("Category")}</th><th>{t("Account")}</th><th>{t("Customer or supplier")}</th><th>{t("Shared between")}</th><th>{t("Status")}</th><th /></tr></thead>
          <tbody>
            {models.map((m) => (
              <tr key={m.id} className={m.is_active ? undefined : "muted"}>
                <td>{m.dimension}</td>
                <td>{m.account ?? t("Any account")}</td>
                <td>{m.party ?? t("Anyone")}</td>
                <td><div className="chips">{m.distribution.map((x) => <span className="chip" key={x.valueId}>{x.name} {Number(x.share)}%</span>)}</div></td>
                <td>{m.is_active ? <span className="badge ok">{t("Active")}</span> : <span className="badge">{t("Off")}</span>}</td>
                <td>{canConfigure && (
                  <Form action={setAnalyticModelActiveAction} submit={m.is_active ? t("Turn off") : t("Turn on")} tone="ghost">
                    <input type="hidden" name="id" value={m.id} /><input type="hidden" name="active" value={m.is_active ? "0" : "1"} />
                  </Form>
                )}</td>
              </tr>
            ))}
            {models.length === 0 && <tr><td colSpan={6} className="muted">{t("No models yet. Add one to tag rent, salaries or a supplier's bills without choosing the tag every time.")}</td></tr>}
          </tbody>
        </table>
      </div>
      {productModels && (
        <>
          <h2>{t("By product")}</h2>
          <p className="muted">{t("Invoice and bill lines for a product are tagged by its model when neither the line nor the document has a tag in that category. Product models come before account and partner models.")}</p>
          {canConfigure && dimensions.map((d) => (
            <AddDialog key={d.id} title={t("New product model for {name}", { name: d.name })} trigger={t("New product model for {name}", { name: d.name })} where="inline" tone="ghost">
              <Form action={saveProductModelAction} submit={t("Add model")}>
                <div className="stack">
                  <input type="hidden" name="dimensionId" value={d.id} />
                  <label>{t("Product")}<select name="productId" required defaultValue="">{[<option key="" value="">—</option>, ...products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)]}</select></label>
                  <TagSplitField splitOnly label={t("Share between")} dimension={{ id: d.id, name: d.name, values: d.values.filter((v) => v.is_active) }} />
                </div>
              </Form>
            </AddDialog>
          ))}
          <div className="scroll">
            <table className="data">
              <thead><tr><th>{t("Category")}</th><th>{t("Product")}</th><th>{t("Shared between")}</th><th>{t("Status")}</th><th /></tr></thead>
              <tbody>
                {productModels.map((m) => (
                  <tr key={m.id} className={m.is_active ? undefined : "muted"}>
                    <td>{m.dimension}</td>
                    <td>{m.product}</td>
                    <td><div className="chips">{m.distribution.map((x) => <span className="chip" key={x.valueId}>{x.name} {Number(x.share)}%</span>)}</div></td>
                    <td>{m.is_active ? <span className="badge ok">{t("Active")}</span> : <span className="badge">{t("Off")}</span>}</td>
                    <td>{canConfigure && (
                      <Form action={setProductModelActiveAction} submit={m.is_active ? t("Turn off") : t("Turn on")} tone="ghost">
                        <input type="hidden" name="id" value={m.id} /><input type="hidden" name="active" value={m.is_active ? "0" : "1"} />
                      </Form>
                    )}</td>
                  </tr>
                ))}
                {productModels.length === 0 && <tr><td colSpan={5} className="muted">{t("No product models yet.")}</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  );
}
