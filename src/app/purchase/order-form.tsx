import type { Product } from "@modules/catalog/service";
import type { Party } from "@modules/contacts/service";
import type { PurchaseOrderView } from "@modules/purchase/service";
import type { OutletRow } from "@/platform/org/outlets";
import type { Dimension } from "@modules/accounting/service";
import { Form } from "../ui/form";
import { LinesEditor } from "../ui/lines-editor";
import { saveOrderAction } from "./actions";

export function OrderForm({ order, suppliers, products, outlets, dimensions = [] }: { dimensions?: Dimension[]; order?: PurchaseOrderView; suppliers: Party[]; products: Product[]; outlets: { id: string; name: string }[] }) {
  return (
    <Form action={saveOrderAction} submit={order ? "Save draft" : "Create order"}>
      <input type="hidden" name="id" value={order?.id ?? ""} />
      <label>
        Supplier
        <select name="supplierId" defaultValue={order?.supplier_id} required>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      </label>
      <label>
        For outlet
        <select name="outletId" defaultValue={order?.outlet_id}>
          {outlets.map((o) => (
            <option key={o.id} value={o.id}>{o.name}</option>
          ))}
        </select>
      </label>
      <label>
        Expected on
        <input name="expectedDate" type="date" defaultValue={order?.expected_date ?? ""} />
      </label>
      {dimensions.map((d) => (
        <label key={d.id}>
          {d.name} (tag for the whole order)
          <select name="tag" defaultValue={order?.tags?.[d.id] ? `${d.id}:${order.tags[d.id]}` : ""}>
            <option value="">—</option>
            {d.values.filter((v) => v.is_active).map((v) => <option key={v.id} value={`${d.id}:${v.id}`}>{v.name}</option>)}
          </select>
        </label>
      ))}
      <LinesEditor
        products={products.map((p) => ({ id: p.id, name: p.name, sku: p.sku, price: p.cost }))}
        initial={(order?.lines ?? []).map((l) => ({ productId: l.product_id, qty: String(Number(l.qty)), price: l.unit_cost, taxRate: String(Number(l.tax_rate)) }))}
        priceLabel="Cost each"
      />
      <label>
        Note
        <textarea name="note" defaultValue={order?.note ?? ""} rows={2} />
      </label>
    </Form>
  );
}
