import { listProducts, listCategories } from "@modules/catalog/service";
import { listPutawayRules } from "@modules/inventory/putaway";
import { listLocations } from "@modules/inventory/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { deletePutawayAction, addPutawayAction } from "../actions";
import { DeleteForm, RowMenu } from "@/app/ui/kit/dialogs";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function PutawayPage() {
  const s = await requireSession();
  const t = await getT();
  const [rules, canEdit, locations, { rows: products }, categories] = await orNotFound(Promise.all([listPutawayRules(s), userCan(s, "inventory.putaway", "create"), listLocations(s), listProducts(s, { pageSize: 500 }), listCategories(s)]));
  const places = locations.filter((l) => l.kind === "internal" && l.is_active);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Putaway rules") }]} />
      <p className="lead">{t("Goods received at one place are sent on to the right shelf or room. A rule for a product wins over one for its category, which wins over one for everything.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Received at")}</th><th>{t("What")}</th><th>{t("Goes to")}</th><th /></tr></thead>
        <tbody>
          {rules.map((r) => (
            <tr key={r.id}><td>{r.from_name}</td><td>{r.product_name ?? (r.category_name ? `${t("Category")}: ${r.category_name}` : t("Everything"))}</td><td>{r.to_name}</td>
              <td>{canEdit && <RowMenu><DeleteForm action={deletePutawayAction} label={t("Delete")} confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={r.id} /></DeleteForm></RowMenu>}</td></tr>
          ))}
          {rules.length === 0 && <tr><td colSpan={4} className="muted">{t("No rules yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 520, marginTop: 16 }}><h3>{t("Add a rule")}</h3>
          <Form action={addPutawayAction} submit={t("Add rule")}>
            <label>{t("Received at")}<select name="fromLocationId">{places.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
            <label>{t("What")}<select name="target"><option value="">{t("Everything")}</option>
              <optgroup label={t("Categories")}>{categories.map((c) => <option key={c.id} value={`c:${c.id}`}>{c.name}</option>)}</optgroup>
              <optgroup label={t("Products")}>{products.filter((p) => p.kind === "goods").map((p) => <option key={p.id} value={`p:${p.id}`}>{p.name}</option>)}</optgroup></select></label>
            <label>{t("Goes to")}<select name="toLocationId">{places.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
          </Form>
        </div>
      )}
    </main>
  );
}
