import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound } from "../../ui/can";
import { adjustAction, issueAction, transferAction } from "../actions";
import { LocationSelect, ProductSelect, loadPickers } from "../pickers";

export const dynamic = "force-dynamic";

export default async function MovePage() {
  const s = await requireSession();
  const { products, places } = await orNotFound(loadPickers(s));
  return (
    <main style={{ maxWidth: 520 }}>
      <h1>Issue, move or count</h1>

      <h2>Issue to a customer</h2>
      <div className="card">
        <Form action={issueAction} submit="Issue">
          <ProductSelect products={products} />
          <LocationSelect places={places} label="From" />
          <label>Quantity<input name="qty" inputMode="decimal" required /></label>
          <label>
            Which batch first?
            <select name="strategy">
              <option value="fefo">Earliest expiry first (recommended)</option>
              <option value="fifo">Oldest received first</option>
            </select>
          </label>
        </Form>
      </div>

      <h2>Move between locations</h2>
      <div className="card">
        <Form action={transferAction} submit="Move">
          <ProductSelect products={products} />
          <LocationSelect places={places} label="From" />
          <LocationSelect places={places} name="toLocationId" label="To" />
          <label>Quantity<input name="qty" inputMode="decimal" required /></label>
        </Form>
      </div>

      <h2>Stock count (managers)</h2>
      <div className="card">
        <Form action={adjustAction} submit="Save count">
          <ProductSelect products={products} />
          <LocationSelect places={places} label="Counted at" />
          <label>Batch id (only for batch-tracked products; see Stock)<input name="lotId" /></label>
          <label>Counted quantity<input name="qty" inputMode="decimal" required /></label>
        </Form>
      </div>
    </main>
  );
}
