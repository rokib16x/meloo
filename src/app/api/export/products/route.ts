import "@modules/index";
import { listCategories, listProducts, listUnits } from "@modules/catalog/service";
import { csvResponse } from "../route-util";

export const dynamic = "force-dynamic";

export const GET = () =>
  csvResponse("products", async (s) => {
    const [cats, { units }] = await Promise.all([listCategories(s), listUnits(s)]);
    const cat = new Map(cats.map((c) => [c.id, c.name]));
    const unit = new Map(units.map((u) => [u.id, u.name]));
    const out: unknown[][] = [];
    for (let page = 1; page < 200; page++) {
      const { rows } = await listProducts(s, { includeInactive: true, page, pageSize: 500 });
      for (const p of rows) out.push([p.sku, p.name, p.barcode, p.kind, p.category_id ? cat.get(p.category_id) : "", unit.get(p.uom_id), p.sale_price, p.cost, p.tracking, p.is_active ? "yes" : "no"]);
      if (rows.length < 500) break;
    }
    return { header: ["sku", "name", "barcode", "kind", "category", "unit", "sale_price", "cost", "tracking", "active"], rows: out };
  });
