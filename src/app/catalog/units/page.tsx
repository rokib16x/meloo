import Link from "next/link";
import { listCategories, listUnits } from "@modules/catalog/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { addCategoryAction, addUnitAction, deleteCategoryAction } from "../actions";
import { AddDialog } from "@/app/ui/kit/dialogs";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function UnitsPage() {
  const s = await requireSession();
  const t = await getT();
  const [{ units, categories: kinds }, cats, canEdit] = await orNotFound(Promise.all([listUnits(s), listCategories(s), userCan(s, "catalog.uom", "create")]));
  return (
    <main>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/catalog/products">{t("← Products")}</Link></nav>
      <ControlPanel crumbs={[{ label: t("Units and categories") }]} />

      <h2>{t("Units")}</h2>
      <p className="muted">{t("Units of the same kind convert exactly into each other. The base unit of each kind is 1.")}</p>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("Kind")}</th><th>{t("Unit")}</th><th>{t("Equals (base units)")}</th></tr></thead>
          <tbody>
            {kinds.flatMap((k) =>
              units.filter((u) => u.category_id === k.id).sort((a, b) => Number(a.ratio) - Number(b.ratio)).map((u) => (
                <tr key={u.id}>
                  <td>{k.name}</td>
                  <td>{u.name} {u.is_base && <span className="chip">{t("Base")}</span>}</td>
                  <td className="num">{Number(u.ratio)}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
      {canEdit && (
        <AddDialog title={t("Add unit")} trigger={t("New")} where="top">
          <Form action={addUnitAction} submit={t("Add unit")}>
            <label>
              {t("Kind")}
              <select name="categoryId">
                {kinds.map((k) => (
                  <option key={k.id} value={k.id}>{k.name}</option>
                ))}
              </select>
            </label>
            <label>
              {t("Name (for example: carton 10kg)")}
              <input name="name" required />
            </label>
            <label>
              {t("Equals how many base units?")}
              <input name="ratio" inputMode="decimal" required placeholder="10" />
            </label>
          </Form>
        </AddDialog>
      )}

      <h2>{t("Product categories")}</h2>
      <div className="chips" style={{ marginBottom: 16 }}>
        {cats.map((c) => (
          <span className="chip" key={c.id}>{c.name}</span>
        ))}
        {cats.length === 0 && <span className="muted">{t("No categories yet.")}</span>}
      </div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 480 }}>
          <Form action={addCategoryAction} submit={t("Add category")}>
            <label>
              {t("Name")}
              <input name="name" required />
            </label>
          </Form>
          {cats.length > 0 && (
            <Form action={deleteCategoryAction} submit={t("Delete category")}>
              <label>
                {t("Delete an unused category")}
                <select name="id">
                  {cats.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
            </Form>
          )}
        </div>
      )}
    </main>
  );
}
