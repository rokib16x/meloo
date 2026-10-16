import { getT } from "@/i18n/server";
import { Form } from "../ui/form";
import { PartsEditor } from "./parts-editor";
import type { BomView } from "@modules/manufacturing/service";
import type { Result } from "../ui/result";

export async function BomForm({ action, bom, products, submit }: { action: (p: Result, f: FormData) => Promise<Result>; bom?: BomView; products: { id: string; name: string; sku: string }[]; submit: string }) {
  const t = await getT();
  return (
    <Form action={action} submit={submit}>
      {bom && <input type="hidden" name="id" value={bom.id} />}
      {!bom && <label>{t("Product it makes")}<select name="productId">{products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}</select></label>}
      <label>{t("Name")}<input name="name" defaultValue={bom?.name ?? ""} placeholder={t("Same as the product")} /></label>
      <label>{t("These parts make how many?")}<input name="qtyProduced" inputMode="decimal" defaultValue={bom ? Number(bom.qty_produced) : 1} /></label>
      <PartsEditor products={products} initial={(bom?.lines_detail ?? []).map((l) => ({ productId: l.product_id, qty: String(Number(l.qty)) }))} />
      <label>{t("Note")}<input name="note" defaultValue={bom?.note ?? ""} /></label>
    </Form>
  );
}
