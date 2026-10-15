import "@modules/index";
import { stockReport } from "@modules/inventory/service";
import { csvResponse } from "../route-util";

export const dynamic = "force-dynamic";

export const GET = () =>
  csvResponse("stock", async (s) => {
    const rows = await stockReport(s);
    const cost = rows.some((r) => r.unit_cost !== undefined);
    return {
      header: ["sku", "product", "unit", "location", "batch", "expiry", "qty", ...(cost ? ["unit_cost", "value"] : [])],
      rows: rows.map((r) => [r.sku, r.product_name, r.uom, r.location_name, r.lot_code, r.expiry_date, r.qty, ...(cost ? [r.unit_cost, r.value] : [])]),
    };
  });
