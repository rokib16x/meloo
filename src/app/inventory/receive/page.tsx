import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound } from "../../ui/can";
import { issueSerialsAction, receiveAction, receiveSerialsAction } from "../actions";
import { LocationSelect, ProductSelect, loadPickers } from "../pickers";

export const dynamic = "force-dynamic";

export default async function ReceivePage() {
  const s = await requireSession();
  const { products, places } = await orNotFound(loadPickers(s));
  const serialProducts = products.filter((p) => p.tracking === "serial");
  return (
    <main style={{ maxWidth: 520 }}>
      <h1>Receive stock</h1>
      <div className="card">
        <Form action={receiveAction} submit="Receive">
          <ProductSelect products={products} />
          <LocationSelect places={places} label="Into" />
          <label>Quantity<input name="qty" inputMode="decimal" required /></label>
          <label>Cost per unit (leave blank to use the product cost)<input name="unitCost" inputMode="decimal" /></label>
          <label>Batch number (for batch-tracked products)<input name="lotCode" /></label>
          <label>Expiry date (for products that expire)<input name="expiryDate" type="date" /></label>
        </Form>
      </div>
      {serialProducts.length > 0 && (
        <>
          <h2>Serial-numbered products</h2>
          <div className="card">
            <Form action={receiveSerialsAction} submit="Receive these serial numbers">
              <ProductSelect products={serialProducts} />
              <LocationSelect places={places} label="Into" />
              <label>Serial numbers, one per line<textarea name="serials" rows={4} required /></label>
              <label>Cost per unit (leave blank to use the product cost)<input name="unitCost" inputMode="decimal" /></label>
            </Form>
          </div>
          <div className="card" style={{ marginTop: 12 }}>
            <h3>Take out by serial number</h3>
            <Form action={issueSerialsAction} submit="Take out">
              <ProductSelect products={serialProducts} />
              <LocationSelect places={places} label="From" />
              <label>Serial numbers, one per line<textarea name="serials" rows={3} required /></label>
            </Form>
          </div>
        </>
      )}
    </main>
  );
}
