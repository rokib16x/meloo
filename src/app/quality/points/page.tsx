import { listProducts, listCategories } from "@modules/catalog/service";
import { listPoints } from "@modules/quality/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { deletePointAction, savePointAction } from "../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function PointsPage() {
  const s = await requireSession();
  const t = await getT();
  const [points, canEdit, { rows: products }, categories] = await orNotFound(Promise.all([listPoints(s, true), userCan(s, "quality.point", "create"), listProducts(s, { pageSize: 500 }), listCategories(s)]));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Quality"), href: "/quality" }, { label: t("What to check") }]} />
      <p className="muted">{t("Each goods receipt gets the checks that match what it brings in, and cannot be put into stock until they are done.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Check")}</th><th>{t("For")}</th><th>{t("How")}</th><th /></tr></thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.id}><td>{p.name} {!p.is_active && <span className="badge">{t("Off")}</span>}</td><td>{p.product_name ?? (p.category_name ? `${t("Category")}: ${p.category_name}` : t("Everything"))}</td>
              <td>{p.kind === "measure" ? t("Reading between {min} and {max} {unit}", { min: p.norm_min ?? "…", max: p.norm_max ?? "…", unit: p.unit ?? "" }) : t("Pass or fail")}</td>
              <td>{canEdit && <RowMenu><Form action={deletePointAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={p.id} /></Form></RowMenu>}</td></tr>
          ))}
          {points.length === 0 && <tr><td colSpan={4} className="muted">{t("No checks defined yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 560, marginTop: 16 }}><h3>{t("Add a check")}</h3>
          <Form action={savePointAction} submit={t("Add check")}>
            <label>{t("Name")}<input name="name" required maxLength={120} /></label>
            <label>{t("For")}<select name="target"><option value="">{t("Everything")}</option>
              <optgroup label={t("Categories")}>{categories.map((c) => <option key={c.id} value={`c:${c.id}`}>{c.name}</option>)}</optgroup>
              <optgroup label={t("Products")}>{products.filter((p) => p.kind === "goods").map((p) => <option key={p.id} value={`p:${p.id}`}>{p.name}</option>)}</optgroup></select></label>
            <label>{t("How")}<select name="kind"><option value="pass_fail">{t("Pass or fail")}</option><option value="measure">{t("A reading with limits")}</option></select></label>
            <label>{t("Lowest allowed reading")}<input name="normMin" inputMode="decimal" /></label>
            <label>{t("Highest allowed reading")}<input name="normMax" inputMode="decimal" /></label>
            <label>{t("Unit")}<input name="unit" maxLength={20} placeholder="°C" /></label>
            <label>{t("Instructions")}<textarea name="instructions" rows={3} /></label>
          </Form>
        </div>
      )}
    </main>
  );
}
