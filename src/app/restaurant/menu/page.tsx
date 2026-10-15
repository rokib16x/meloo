import { catalogue } from "@modules/index";
import { listProducts } from "@modules/catalog/service";
import { listModifierGroups, listRecipes, listTables } from "@modules/restaurant/service";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { addGroupAction, addOptionAction, addTableAction, attachGroupAction, recipeAction, stationAction } from "../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function MenuSetup() {
  const s = await requireSession();
  const [groups, recipes, tables, products] = await orNotFound(Promise.all([listModifierGroups(s), listRecipes(s), listTables(s), listProducts(s, { pageSize: 500 })]));
  const canEdit = await userCan(s, "restaurant.menu", "create");
  const canTables = await userCan(s, "restaurant.table", "create");
  const outlets = canTables ? await outletChoices(s, catalogue, "restaurant.table", "create") : [];
  const items = products.rows.filter((p) => p.kind === "service");
  const goods = products.rows.filter((p) => p.kind === "goods");
  return (
    <main>
      <h1>Menu setup</h1>

      <h2>Tables</h2>
      <p className="muted">{tables.map((t) => `${t.name} (${t.seats})`).join(" · ") || "No tables yet."}</p>
      {canTables && (
        <div className="card" style={{ maxWidth: 420 }}>
          <Form action={addTableAction} submit="Add table">
            <label>Name<input name="name" required placeholder="T1" /></label>
            <label>Seats<input name="seats" inputMode="numeric" defaultValue="2" /></label>
            <label>Outlet<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          </Form>
        </div>
      )}

      <h2>Choices guests can make</h2>
      <div className="grid">
        {groups.map((g) => (
          <section className="card" key={g.id}>
            <h3>{g.name}</h3>
            <p className="muted">{g.min_select > 0 ? `Choose ${g.min_select}` : "Optional"}, up to {g.max_select} · on {g.products} item{g.products === 1 ? "" : "s"}</p>
            <div className="chips">{g.options.map((o) => <span className="chip" key={o.id}>{o.name}{Number(o.extra_price) > 0 ? ` +${Number(o.extra_price)}` : ""}</span>)}</div>
            {canEdit && (
              <Form action={addOptionAction} submit="Add option">
                <input type="hidden" name="groupId" value={g.id} />
                <label>Option<input name="name" required placeholder="Oat milk" /></label>
                <label>Extra price<input name="extraPrice" inputMode="decimal" defaultValue="0" /></label>
                <label>Also uses (optional)<select name="ingredientId"><option value="">—</option>{goods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                <label>Amount<input name="ingredientQty" inputMode="decimal" defaultValue="1" /></label>
              </Form>
            )}
          </section>
        ))}
        {groups.length === 0 && <p className="muted">No choices yet.</p>}
      </div>
      {canEdit && (
        <div className="grid" style={{ marginTop: 16 }}>
          <div className="card">
            <h3>New group</h3>
            <Form action={addGroupAction} submit="Add group">
              <label>Name<input name="name" required placeholder="Size" /></label>
              <label>Must choose at least<input name="minSelect" inputMode="numeric" defaultValue="0" /></label>
              <label>Can choose up to<input name="maxSelect" inputMode="numeric" defaultValue="1" /></label>
            </Form>
          </div>
          <div className="card">
            <h3>Offer a group on an item</h3>
            <Form action={attachGroupAction} submit="Attach">
              <label>Item<select name="productId">{items.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
              <label>Group<select name="groupId">{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
            </Form>
          </div>
          <div className="card">
            <h3>Prepared at</h3>
            <Form action={stationAction} submit="Save">
              <label>Item<select name="productId">{items.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
              <label>Station<select name="station"><option value="kitchen">Kitchen</option><option value="bar">Bar</option></select></label>
            </Form>
          </div>
        </div>
      )}

      <h2>Recipes</h2>
      <p className="muted">Menu items are Service products. A recipe says which stocked ingredients one serving uses; they come off stock when the tab is paid.</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>Item</th><th>Uses</th><th style={right}>Price</th><th style={right}>Cost</th><th style={right}>Left</th></tr></thead>
        <tbody>
          {recipes.map((r) => <tr key={r.id}><td>{r.product_name}</td><td>{r.lines.map((l) => `${Number(l.qty)} ${l.uom} ${l.name}`).join(", ")}</td><td className="num" style={right}>{r.sale_price}</td><td className="num" style={right}>{r.cost_per_serving}</td><td className="num" style={right}><strong>{r.margin}</strong></td></tr>)}
          {recipes.length === 0 && <tr><td colSpan={5} className="muted">No recipes yet.</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 520, marginTop: 16 }}>
          <h3>Set a recipe</h3>
          <Form action={recipeAction} submit="Save recipe">
            <label>Menu item<select name="productId">{items.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div className="refund-row" key={i}>
                <select name={`ing${i}`} aria-label={`Ingredient ${i + 1}`}><option value="">Ingredient {i + 1}</option>{goods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                <input name={`qty${i}`} inputMode="decimal" placeholder="Amount" style={{ width: 100 }} aria-label={`Amount ${i + 1}`} />
              </div>
            ))}
          </Form>
        </div>
      )}
    </main>
  );
}
