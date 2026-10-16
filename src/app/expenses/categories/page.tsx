import { listCategories } from "@modules/expenses/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { saveCategoryAction } from "../actions";

export const dynamic = "force-dynamic";

/** The kinds of expense and the spending rules checked when a claim is sent. */
export default async function ExpenseCategories() {
  const s = await requireSession();
  const t = await getT();
  const [cats, canEdit] = await orNotFound(Promise.all([listCategories(s, true), userCan(s, "expenses.category", "write")]));
  const num = (v: string | null) => (v === null ? "" : String(Number(v)));
  return (
    <main style={{ maxWidth: 820 }}>
      <ControlPanel crumbs={[{ label: t("Expenses"), href: "/expenses" }, { label: t("Kinds of expense") }]} />
      <p className="muted">{t("Limits are checked when a claim is sent. Leave a field empty for no limit. A receipt is always asked for unless you set an amount below which it is not.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Name")}</th><th>{t("Most per claim")}</th><th>{t("Most per person per month")}</th><th>{t("Receipt needed over")}</th><th>{t("In use")}</th><th /></tr></thead>
        <tbody>
          {cats.map((c) => canEdit ? (
            <tr key={c.id}><td colSpan={6}>
              <Form action={saveCategoryAction} submit={t("Save")} className="inline-row">
                <input type="hidden" name="id" value={c.id} />
                <input name="name" defaultValue={c.name} required maxLength={60} aria-label={t("Name")} />
                <input name="maxPerClaim" defaultValue={num(c.max_per_claim)} inputMode="decimal" aria-label={t("Most per claim")} style={{ width: 110 }} />
                <input name="maxPerMonth" defaultValue={num(c.max_per_month)} inputMode="decimal" aria-label={t("Most per person per month")} style={{ width: 110 }} />
                <input name="receiptOver" defaultValue={num(c.receipt_over)} inputMode="decimal" aria-label={t("Receipt needed over")} style={{ width: 110 }} />
                <label className="inline"><input type="checkbox" name="isActive" defaultChecked={c.is_active} /> {t("In use")}</label>
              </Form>
            </td></tr>
          ) : (
            <tr key={c.id}><td>{c.name}</td><td className="num">{num(c.max_per_claim) || "—"}</td><td className="num">{num(c.max_per_month) || "—"}</td><td className="num">{num(c.receipt_over) || t("always")}</td><td>{c.is_active ? t("yes") : t("no")}</td><td /></tr>
          ))}
        </tbody>
      </table></div>
      {canEdit && <div className="card" style={{ maxWidth: 520, marginTop: 16 }}>
        <Form action={saveCategoryAction} submit={t("Add a kind of expense")}>
          <label>{t("Name")}<input name="name" required maxLength={60} /></label>
          <label>{t("Most per claim")}<input name="maxPerClaim" inputMode="decimal" /></label>
          <label>{t("Most per person per month")}<input name="maxPerMonth" inputMode="decimal" /></label>
          <label>{t("Receipt needed over")}<input name="receiptOver" inputMode="decimal" /></label>
        </Form>
      </div>}
    </main>
  );
}
