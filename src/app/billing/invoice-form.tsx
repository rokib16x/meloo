import type { Product } from "@modules/catalog/service";
import type { Party } from "@modules/contacts/service";
import type { Dimension } from "@modules/accounting/service";
import type { InvoiceView, PaymentTerm, Tax } from "@modules/billing/service";
import { getT } from "@/i18n/server";
import { Form } from "../ui/form";
import { LinesEditor } from "../ui/lines-editor";
import { saveInvoiceAction } from "./actions";

export async function InvoiceForm({ invoice, kind, parties, products, outlets, dimensions, taxes = [], terms = [], currencies = [] }: {
  invoice?: InvoiceView;
  kind: string;
  parties: Party[];
  products: Product[];
  outlets: { id: string; name: string }[];
  dimensions: Dimension[];
  taxes?: Tax[];
  terms?: PaymentTerm[];
  currencies?: { code: string; name: string; is_base: boolean }[];
}) {
  const t = await getT();
  const out = kind === "out_invoice" || kind === "out_refund";
  const today = new Date().toISOString().slice(0, 10);
  return (
    <Form action={saveInvoiceAction} submit={invoice ? t("Save draft") : t("Create draft")}>
      <input type="hidden" name="id" value={invoice?.id ?? ""} />
      <input type="hidden" name="kind" value={kind} />
      <label>{out ? t("Customer") : t("Supplier")}<select name="partyId" defaultValue={invoice?.party_id} required>{parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label>{t("Outlet")}<select name="outletId" defaultValue={invoice?.outlet_id}>{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
      <label>{t("Date")}<input name="invoiceDate" type="date" defaultValue={invoice?.invoice_date ?? today} required /></label>
      {terms.length ? (
        <label>{t("Payment terms")}<select name="termId" defaultValue={invoice?.term_id ?? ""}>{terms.map((x) => <option key={x.id} value={x.id}>{x.name}{x.lines.length ? ` (${t("{n} instalments", { n: x.lines.length })})` : x.days ? ` (${t("{n} days", { n: x.days })})` : ""}{Number(x.discount_pct) > 0 ? ` · ${t("{pct}% off within {n} days", { pct: Number(x.discount_pct), n: x.discount_days })}` : ""}</option>)}</select></label>
      ) : (
        <label>{t("Payment terms (days until due)")}<input name="termsDays" type="number" min={0} max={365} defaultValue={0} /></label>
      )}
      {currencies.length > 1 && (
        <>
          <label>{t("Currency")}<select name="currency" defaultValue={invoice?.currency ?? ""}>{currencies.map((c) => <option key={c.code} value={c.is_base ? "" : c.code}>{c.code} · {c.name}</option>)}</select></label>
          <label>{t("Exchange rate")}<input name="fxRate" inputMode="decimal" placeholder={t("Leave empty to use the rate of the day")} defaultValue={invoice?.currency ? Number(invoice.fx_rate) : ""} /></label>
        </>
      )}
      {!out && <label>{t("Supplier's invoice number")}<input name="ref" defaultValue={invoice?.ref ?? ""} /></label>}
      {dimensions.map((d) => (
        <label key={d.id}>
          {t("{name} (tag for the whole document)", { name: d.name })}
          <select name="tag" defaultValue={invoice?.tags[d.id] ? `${d.id}:${invoice.tags[d.id]}` : ""}>
            <option value="">—</option>
            {d.values.filter((v) => v.is_active).map((v) => <option key={v.id} value={`${d.id}:${v.id}`}>{v.name}</option>)}
          </select>
        </label>
      ))}
      <label className="checks"><span><input type="checkbox" name="pricesIncludeTax" /> {t("The prices I type already include the tax")}</span></label>
      <LinesEditor
        products={products.map((p) => ({ id: p.id, name: p.name, sku: p.sku, price: out ? p.sale_price : p.cost }))}
        initial={(invoice?.lines ?? []).map((l) => ({ productId: l.product_id ?? "", description: l.description ?? "", qty: String(Number(l.qty)), price: l.unit_price, discount: String(Number(l.discount_pct)), taxRate: String(Number(l.tax_rate)) }))}
        priceLabel={t("Price each")}
        withDiscount={out}
        defaultTax="15"
        allowFree
        taxes={taxes.length ? taxes.map((x) => ({ name: x.name, rate: x.rate })) : undefined}
      />
      <label>{t("Note")}<textarea name="note" defaultValue={invoice?.note ?? ""} rows={2} /></label>
    </Form>
  );
}
