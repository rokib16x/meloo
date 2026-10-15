import type { Product } from "@modules/catalog/service";
import type { Party } from "@modules/contacts/service";
import type { SalesOrderView } from "@modules/sales/service";
import type { Dimension } from "@modules/accounting/service";
import { Form } from "../ui/form";
import { LinesEditor } from "../ui/lines-editor";
import { saveOrderAction } from "./actions";

export function OrderForm({ order, customers, products, outlets, canDiscount, dimensions = [] }: { dimensions?: Dimension[]; order?: SalesOrderView; customers: Party[]; products: Product[]; outlets: { id: string; name: string }[]; canDiscount: boolean }) {
  return (
    <Form action={saveOrderAction} submit={order ? "Save quote" : "Create quote"}>
      <input type="hidden" name="id" value={order?.id ?? ""} />
      <label>
        Customer
        <select name="customerId" defaultValue={order?.customer_id} required>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </label>
      <label>
        Sold from outlet
        <select name="outletId" defaultValue={order?.outlet_id}>
          {outlets.map((o) => (
            <option key={o.id} value={o.id}>{o.name}</option>
          ))}
        </select>
      </label>
      <label>
        Quote valid until
        <input name="validUntil" type="date" defaultValue={order?.valid_until ?? ""} />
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
        products={products.map((p) => ({ id: p.id, name: p.name, sku: p.sku, price: p.sale_price }))}
        initial={(order?.lines ?? []).map((l) => ({ productId: l.product_id, qty: String(Number(l.qty)), price: l.unit_price, discount: String(Number(l.discount_pct)), taxRate: String(Number(l.tax_rate)), optional: l.is_optional }))}
        priceLabel="Price each"
        withDiscount={canDiscount}
        withOptional
        autoPrice
      />
      <label>
        Note
        <textarea name="note" defaultValue={order?.note ?? ""} rows={2} />
      </label>
    </Form>
  );
}
