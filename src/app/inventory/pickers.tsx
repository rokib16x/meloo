import { getT } from "@/i18n/server";
import { listProducts } from "@modules/catalog/service";
import { listLocations } from "@modules/inventory/service";
import type { SessionUser } from "@/platform/auth/session";

/** Product and location choices for the stock forms. */
export async function loadPickers(s: SessionUser) {
  const [{ rows: products }, locations] = await Promise.all([listProducts(s, { pageSize: 500 }), listLocations(s)]);
  return { products: products.filter((p) => p.kind === "goods"), places: locations.filter((l) => l.kind === "internal" && l.is_active) };
}
export type Pickers = Awaited<ReturnType<typeof loadPickers>>;

export async function ProductSelect({ products }: { products: Pickers["products"] }) {
  const t = await getT();
  return (
    <label>
      {t("Product")}
      <select name="productId" required>
        {products.map((p) => (
          <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
        ))}
      </select>
    </label>
  );
}
export async function LocationSelect({ places, name = "locationId", label }: { places: Pickers["places"]; name?: string; label?: string }) {
  const t = await getT();
  return (
    <label>
      {label ?? t("Where")}
      <select name={name} required>
        {places.map((l) => (
          <option key={l.id} value={l.id}>{l.name}</option>
        ))}
      </select>
    </label>
  );
}
