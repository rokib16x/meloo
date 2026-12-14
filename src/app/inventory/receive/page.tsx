import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound } from "../../ui/can";
import { issueSerialsAction, receiveAction, receiveSerialsAction } from "../actions";
import { LocationSelect, ProductSelect, loadPickers } from "../pickers";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function ReceivePage() {
  const s = await requireSession();
  const t = await getT();
  const { products, places } = await orNotFound(loadPickers(s));
  const serialProducts = products.filter((p) => p.tracking === "serial");
  return (
    <main style={{ maxWidth: 520 }}>
      <ControlPanel crumbs={[{ label: t("Receive stock") }]} />
      <div className="card">
        <Form action={receiveAction} submit={t("Receive")}>
          <ProductSelect products={products} />
          <LocationSelect places={places} label={t("Into")} />
          <label>{t("Quantity")}<input name="qty" inputMode="decimal" required /></label>
          <label>{t("Cost per unit (leave blank to use the product cost)")}<input name="unitCost" inputMode="decimal" /></label>
          <label>{t("Batch number (for batch-tracked products)")}<input name="lotCode" /></label>
          <label>{t("Expiry date (for products that expire)")}<input name="expiryDate" type="date" /></label>
        </Form>
      </div>
      {serialProducts.length > 0 && (
        <>
          <h2>{t("Serial-numbered products")}</h2>
          <div className="card">
            <Form action={receiveSerialsAction} submit={t("Receive these serial numbers")}>
              <ProductSelect products={serialProducts} />
              <LocationSelect places={places} label={t("Into")} />
              <label>{t("Serial numbers, one per line")}<textarea name="serials" rows={4} required /></label>
              <label>{t("Cost per unit (leave blank to use the product cost)")}<input name="unitCost" inputMode="decimal" /></label>
            </Form>
          </div>
          <div className="card" style={{ marginTop: 12 }}>
            <h3>{t("Take out by serial number")}</h3>
            <Form action={issueSerialsAction} submit={t("Take out")}>
              <ProductSelect products={serialProducts} />
              <LocationSelect places={places} label={t("From")} />
              <label>{t("Serial numbers, one per line")}<textarea name="serials" rows={3} required /></label>
            </Form>
          </div>
        </>
      )}
    </main>
  );
}
