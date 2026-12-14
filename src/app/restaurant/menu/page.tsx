import Link from "next/link";
import { catalogue } from "@modules/index";
import { listProducts } from "@modules/catalog/service";
import { getServiceCharge, listModifierGroups, listRecipes, listTables } from "@modules/restaurant/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { serviceChargeAction, addGroupAction, addOptionAction, addTableAction, attachGroupAction, recipeAction, stationAction } from "../actions";
import { AddDialog } from "@/app/ui/kit/dialogs";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function MenuSetup() {
  const s = await requireSession();
  const t = await getT();
  const [groups, recipes, tables, products, svc] = await orNotFound(Promise.all([listModifierGroups(s), listRecipes(s), listTables(s), listProducts(s, { pageSize: 500 }), getServiceCharge(s)]));
  const canEdit = await userCan(s, "restaurant.menu", "create");
  const canTables = await userCan(s, "restaurant.table", "create");
  const outlets = canTables ? await outletChoices(s, catalogue, "restaurant.table", "create") : [];
  const items = products.rows.filter((p) => p.kind === "service");
  const goods = products.rows.filter((p) => p.kind === "goods");
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Menu setup") }]} />

      <h2>{t("Service charge")}</h2>
      <p className="muted">{t("A share of the bill added as its own line when a tab is paid. It is booked to a service product and taxed like the rest. Leave at 0 for none.")}</p>
      {canEdit ? (
        <div className="card" style={{ maxWidth: 420, marginBottom: 16 }}>
          <Form action={serviceChargeAction} submit={t("Save")}>
            <label>{t("Share of the bill (%)")}<input name="pct" inputMode="decimal" defaultValue={String(Number(svc.pct))} /></label>
            <label>{t("Booked to")}<select name="productId" defaultValue={svc.product_id ?? ""}><option value="" />{items.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          </Form>
        </div>
      ) : <p>{Number(svc.pct) > 0 ? `${Number(svc.pct)}% · ${svc.product_name}` : t("None")}</p>}

      <h2>{t("Tables")}</h2>
      <p className="muted">{t("Move, reshape and colour tables on the")} <Link href="/restaurant">{t("floor plan")}</Link> ({t("Edit floor")}).</p>
      <p className="muted">{tables.map((tb) => `${tb.name} (${tb.seats})`).join(" · ") || t("No tables yet.")}</p>
      {canTables && (
        <AddDialog title={t("Add table")} trigger={t("Add table")} where="inline">
          <Form action={addTableAction} submit={t("Add table")}>
            <label>{t("Name")}<input name="name" required placeholder="T1" /></label>
            <label>{t("Seats")}<input name="seats" inputMode="numeric" defaultValue="2" /></label>
            <label>{t("Outlet")}<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          </Form>
        </AddDialog>
      )}

      <h2>{t("Choices guests can make")}</h2>
      <div className="grid">
        {groups.map((g) => (
          <section className="card" key={g.id}>
            <h3>{g.name}</h3>
            <p className="muted">{g.min_select > 0 ? t("Choose {n}", { n: g.min_select }) : t("Optional")}, {t("up to {n}", { n: g.max_select })} · {g.products === 1 ? t("on {n} item", { n: g.products }) : t("on {n} items", { n: g.products })}</p>
            <div className="chips">{g.options.map((o) => <span className="chip" key={o.id}>{o.name}{Number(o.extra_price) > 0 ? ` +${Number(o.extra_price)}` : ""}</span>)}</div>
            {canEdit && (
              <Form action={addOptionAction} submit={t("Add option")}>
                <input type="hidden" name="groupId" value={g.id} />
                <label>{t("Option")}<input name="name" required placeholder={t("Oat milk")} /></label>
                <label>{t("Extra price")}<input name="extraPrice" inputMode="decimal" defaultValue="0" /></label>
                <label>{t("Also uses (optional)")}<select name="ingredientId"><option value="">—</option>{goods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                <label>{t("Amount")}<input name="ingredientQty" inputMode="decimal" defaultValue="1" /></label>
              </Form>
            )}
          </section>
        ))}
        {groups.length === 0 && <p className="muted">{t("No choices yet.")}</p>}
      </div>
      {canEdit && (
        <div className="grid" style={{ marginTop: 16 }}>
          <div className="card">
            <h3>{t("New group")}</h3>
            <Form action={addGroupAction} submit={t("Add group")}>
              <label>{t("Name")}<input name="name" required placeholder={t("Size")} /></label>
              <label>{t("Must choose at least")}<input name="minSelect" inputMode="numeric" defaultValue="0" /></label>
              <label>{t("Can choose up to")}<input name="maxSelect" inputMode="numeric" defaultValue="1" /></label>
            </Form>
          </div>
          <div className="card">
            <h3>{t("Offer a group on an item")}</h3>
            <Form action={attachGroupAction} submit={t("Attach")}>
              <label>{t("Item")}<select name="productId">{items.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
              <label>{t("Group")}<select name="groupId">{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
            </Form>
          </div>
          <div className="card">
            <h3>{t("Prepared at")}</h3>
            <Form action={stationAction} submit={t("Save")}>
              <label>{t("Item")}<select name="productId">{items.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
              <label>{t("Station")}<select name="station"><option value="kitchen">{t("Kitchen")}</option><option value="bar">{t("Bar")}</option></select></label>
            </Form>
          </div>
        </div>
      )}

      <h2>{t("Recipes")}</h2>
      <p className="muted">{t("Menu items are Service products. A recipe says which stocked ingredients one serving uses; they come off stock when the tab is paid.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Item")}</th><th>{t("Uses")}</th><th style={right}>{t("Price")}</th><th style={right}>{t("Cost")}</th><th style={right}>{t("Left")}</th></tr></thead>
        <tbody>
          {recipes.map((r) => <tr key={r.id}><td>{r.product_name}</td><td>{r.lines.map((l) => `${Number(l.qty)} ${l.uom} ${l.name}`).join(", ")}</td><td className="num" style={right}>{r.sale_price}</td><td className="num" style={right}>{r.cost_per_serving}</td><td className="num" style={right}><strong>{r.margin}</strong></td></tr>)}
          {recipes.length === 0 && <tr><td colSpan={5} className="muted">{t("No recipes yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 520, marginTop: 16 }}>
          <h3>{t("Set a recipe")}</h3>
          <Form action={recipeAction} submit={t("Save recipe")}>
            <label>{t("Menu item")}<select name="productId">{items.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div className="refund-row" key={i}>
                <select name={`ing${i}`} aria-label={t("Ingredient {n}", { n: i + 1 })}><option value="">{t("Ingredient {n}", { n: i + 1 })}</option>{goods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                <input name={`qty${i}`} inputMode="decimal" placeholder={t("Amount")} style={{ width: 100 }} aria-label={t("Amount {n}", { n: i + 1 })} />
              </div>
            ))}
          </Form>
        </div>
      )}
    </main>
  );
}
