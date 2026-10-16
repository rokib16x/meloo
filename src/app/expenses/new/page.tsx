import { listCategories } from "@modules/expenses/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { createExpenseAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewClaim() {
  const s = await requireSession();
  const t = await getT();
  const cats = await orNotFound(listCategories(s));
  return (
    <main style={{ maxWidth: 620 }}>
      <ControlPanel crumbs={[{ label: t("Expenses"), href: "/expenses" }, { label: t("New claim") }]} />
      <div className="card"><Form action={createExpenseAction} submit={t("Create claim")}>
        <label>{t("What was it for?")}<input name="description" required maxLength={300} /></label>
        <label>{t("Category")}<select name="categoryId">{cats.map((c) => <option key={c.id} value={c.id}>{c.name}{c.max_per_claim ? ` (${t("up to {amount} a claim", { amount: String(Number(c.max_per_claim)) })})` : ""}</option>)}</select></label>
        <label>{t("Date")}<input name="expenseDate" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} /></label>
        <label>{t("Amount")}<input name="amount" inputMode="decimal" required /></label>
        <p className="muted">{t("Attach the receipt on the next screen, then send the claim.")}</p>
      </Form></div>
    </main>
  );
}
