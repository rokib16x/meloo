import Link from "next/link";
import { notFound } from "next/navigation";
import { listProducts } from "@modules/catalog/service";
import { listParties } from "@modules/contacts/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { createRfqAction } from "../../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function NewRfq() {
  const s = await requireSession();
  const t = await getT();
  if (!(await userCan(s, "purchase.rfq", "create"))) notFound();
  const [{ rows: suppliers }, { rows: products }] = await Promise.all([listParties(s, { role: "supplier", pageSize: 300 }), listProducts(s, { pageSize: 500 })]);
  const rows = [0, 1, 2, 3, 4];
  return (
    <main style={{ maxWidth: 640 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/purchase/rfq">← {t("Price requests")}</Link></nav>
      <ControlPanel crumbs={[{ label: t("New price request") }]} />
      <div className="card">
        <Form action={createRfqAction} submit={t("Create the request")}>
          <fieldset><legend>{t("What you want to buy")}</legend>
            {rows.map((i) => (
              <div key={i} style={{ display: "flex", gap: 8, marginBottom: 6 }}>
                <select name="productId" aria-label={t("Product")} style={{ flex: 1 }}><option value="">—</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}</select>
                <input name="qty" inputMode="decimal" placeholder={t("Quantity")} aria-label={t("Quantity")} style={{ width: 110 }} />
              </div>
            ))}
          </fieldset>
          <fieldset><legend>{t("Ask these suppliers (at least two)")}</legend>
            <div className="checks">{suppliers.map((p) => <label key={p.id}><input type="checkbox" name="supplierIds" value={p.id} /> {p.name}</label>)}</div>
          </fieldset>
          <label>{t("Note")}<textarea name="note" rows={2} /></label>
        </Form>
      </div>
    </main>
  );
}
