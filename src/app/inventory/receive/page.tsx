import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound } from "../../ui/can";
import { receiveAction } from "../actions";
import { LocationSelect, ProductSelect, loadPickers } from "../pickers";

export const dynamic = "force-dynamic";

export default async function ReceivePage() {
  const s = await requireSession();
  const { products, places } = await orNotFound(loadPickers(s));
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
    </main>
  );
}
