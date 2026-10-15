import type { Category, Product, Uom } from "@modules/catalog/service";
import { getT } from "@/i18n/server";
import { Form } from "../ui/form";
import { saveProductAction } from "./actions";

export async function ProductForm({ product, units, categories, readOnly, access }: { product?: Product; units: Uom[]; categories: Category[]; readOnly?: boolean; access?: { hidden: string[]; locked: string[] } }) {
  const t = await getT();
  const hidden = (f: string) => access?.hidden.includes(f) ?? false;
  const locked = (f: string) => access?.locked.includes(f) ?? false;
  return (
    <Form action={saveProductAction} submit={product ? t("Save") : t("Add product")}>
      <input type="hidden" name="id" value={product?.id ?? ""} />
      <fieldset disabled={readOnly} style={{ display: "grid", gap: 16, border: 0, padding: 0 }}>
        <label>
          {t("Name")}
          <input name="name" defaultValue={product?.name ?? ""} required />
        </label>
        <label>
          {t("Code (SKU)")}
          <input name="sku" defaultValue={product?.sku ?? ""} required />
        </label>
        <label>
          {t("Barcode")}
          <input name="barcode" defaultValue={product?.barcode ?? ""} inputMode="numeric" />
        </label>
        <label>
          {t("Type")}
          <select name="kind" defaultValue={product?.kind ?? "goods"}>
            <option value="goods">{t("Goods (stocked items)")}</option>
            <option value="service">{t("Service")}</option>
          </select>
        </label>
        <label>
          {t("Category")}
          <select name="categoryId" defaultValue={product?.category_id ?? ""}>
            <option value="">{t("No category")}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label>
          {t("Unit")}
          <select name="uomId" defaultValue={product?.uom_id ?? units.find((u) => u.name === "pcs")?.id} required>
            {units.map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>
        </label>
        {!hidden("sale_price") && (
          <label>
            {t("Selling price")}
            <input name="salePrice" defaultValue={product?.sale_price ?? "0"} inputMode="decimal" pattern="\d+(\.\d{1,4})?" disabled={locked("sale_price")} />
          </label>
        )}
        {!hidden("cost") && (
          <label>
            {t("Cost")}
            <input name="cost" defaultValue={product?.cost ?? "0"} inputMode="decimal" pattern="\d+(\.\d{1,4})?" disabled={locked("cost")} />
          </label>
        )}
        <label>
          {t("Batch tracking")}
          <select name="tracking" defaultValue={product?.tracking ?? "none"}>
            <option value="none">{t("None")}</option>
            <option value="lot">{t("Batch number")}</option>
            <option value="lot_expiry">{t("Batch number and expiry date")}</option>
            <option value="serial">{t("Serial number for every unit")}</option>
          </select>
          <span className="muted">{t("Use for food, medicine and anything that expires or must be traceable. Services can't be tracked.")}</span>
        </label>
        <label>
          {t("Description")}
          <textarea name="description" defaultValue={product?.description ?? ""} rows={3} />
        </label>
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
          <input type="checkbox" name="isActive" value="yes" defaultChecked={product?.is_active ?? true} /> {t("Active")}
        </label>
      </fieldset>
    </Form>
  );
}
