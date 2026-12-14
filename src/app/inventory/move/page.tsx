import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound } from "../../ui/can";
import { adjustAction, issueAction, transferAction } from "../actions";
import { LocationSelect, ProductSelect, loadPickers } from "../pickers";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function MovePage() {
  const s = await requireSession();
  const t = await getT();
  const { products, places } = await orNotFound(loadPickers(s));
  return (
    <main style={{ maxWidth: 520 }}>
      <ControlPanel crumbs={[{ label: t("Issue, move or count") }]} />

      <h2>{t("Issue to a customer")}</h2>
      <div className="card">
        <Form action={issueAction} submit={t("Issue")}>
          <ProductSelect products={products} />
          <LocationSelect places={places} label={t("From")} />
          <label>{t("Quantity")}<input name="qty" inputMode="decimal" required /></label>
          <label>
            {t("Which batch first?")}
            <select name="strategy">
              <option value="fefo">{t("Earliest expiry first (recommended)")}</option>
              <option value="fifo">{t("Oldest received first")}</option>
            </select>
          </label>
        </Form>
      </div>

      <h2>{t("Move between locations")}</h2>
      <div className="card">
        <Form action={transferAction} submit={t("Move")}>
          <ProductSelect products={products} />
          <LocationSelect places={places} label={t("From")} />
          <LocationSelect places={places} name="toLocationId" label={t("To")} />
          <label>{t("Quantity")}<input name="qty" inputMode="decimal" required /></label>
        </Form>
      </div>

      <h2>{t("Stock count (managers)")}</h2>
      <div className="card">
        <Form action={adjustAction} submit={t("Save count")}>
          <ProductSelect products={products} />
          <LocationSelect places={places} label={t("Counted at")} />
          <label>{t("Batch id (only for batch-tracked products; see Stock)")}<input name="lotId" /></label>
          <label>{t("Counted quantity")}<input name="qty" inputMode="decimal" required /></label>
        </Form>
      </div>
    </main>
  );
}
