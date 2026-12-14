import { listCategories, type Category } from "@modules/expenses/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { saveCategoryAction } from "../actions";
import { AddDialog, EditDialog, RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

/** The kinds of expense: a fixed price per unit when there is one (mileage), a guideline shown on the claim, and the spending rules checked when a claim is sent. */
export default async function ExpenseCategories() {
  const s = await requireSession();
  const t = await getT();
  const [cats, canEdit] = await orNotFound(Promise.all([listCategories(s, true), userCan(s, "expenses.category", "write")]));
  const num = (v: string | null) => (v === null ? "" : String(Number(v)));
  const fields = (c?: Category) => (
    <>
      {c && <input type="hidden" name="id" value={c.id} />}
      <label>{t("Name")}<input name="name" required maxLength={60} defaultValue={c?.name} /></label>
      <label>{t("Reference")}<input name="code" maxLength={20} defaultValue={c?.code ?? ""} placeholder={t("e.g. MIL")} /></label>
      <div className="form-2">
        <label>{t("Price per unit")}<input name="unitCost" inputMode="decimal" defaultValue={num(c?.unit_cost ?? null)} /></label>
        <label>{t("Unit")}<input name="unitLabel" maxLength={20} defaultValue={c?.unit_label ?? ""} placeholder={t("e.g. km")} /></label>
      </div>
      <p className="muted">{t("Leave the price empty when people type what they spent. With a price, they give the quantity and the amount is worked out.")}</p>
      <label>{t("Guideline")}<input name="guideline" maxLength={300} defaultValue={c?.guideline ?? ""} placeholder={t("e.g. Hotel, plane ticket, taxi")} /></label>
      <div className="form-2">
        <label>{t("Most per claim")}<input name="maxPerClaim" inputMode="decimal" defaultValue={num(c?.max_per_claim ?? null)} /></label>
        <label>{t("Most per person per month")}<input name="maxPerMonth" inputMode="decimal" defaultValue={num(c?.max_per_month ?? null)} /></label>
      </div>
      <label>{t("Receipt needed over")}<input name="receiptOver" inputMode="decimal" defaultValue={num(c?.receipt_over ?? null)} /></label>
      {c && <label className="inline"><input type="checkbox" name="isActive" defaultChecked={c.is_active} /> {t("In use")}</label>}
    </>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Expenses"), href: "/expenses" }, { label: t("Kinds of expense") }]}
        actions={canEdit ? <AddDialog title={t("Add a kind of expense")} trigger={t("New")} where="top"><Form action={saveCategoryAction} submit={t("Add a kind of expense")}>{fields()}</Form></AddDialog> : undefined} />
      <p className="muted">{t("Limits are checked when a claim is sent. Leave a field empty for no limit. A receipt is always asked for unless you set an amount below which it is not.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Name")}</th><th>{t("Reference")}</th><th className="num">{t("Price per unit")}</th><th className="num">{t("Most per claim")}</th><th className="num">{t("Most per person per month")}</th><th className="num">{t("Receipt needed over")}</th><th>{t("In use")}</th><th /></tr></thead>
        <tbody>
          {cats.map((c) => (
            <tr key={c.id} className={c.is_active ? undefined : "muted"}>
              <td>{c.name}{c.guideline && <div className="muted small">{c.guideline}</div>}</td>
              <td>{c.code ?? ""}</td>
              <td className="num">{c.unit_cost ? `${c.unit_cost} / ${c.unit_label ?? t("unit")}` : "—"}</td>
              <td className="num">{num(c.max_per_claim) || "—"}</td>
              <td className="num">{num(c.max_per_month) || "—"}</td>
              <td className="num">{num(c.receipt_over) || t("always")}</td>
              <td>{c.is_active ? t("yes") : t("no")}</td>
              <td className="cfg-actions">{canEdit && <RowMenu><EditDialog title={c.name} label={t("Edit")}><Form action={saveCategoryAction} submit={t("Save")}>{fields(c)}</Form></EditDialog></RowMenu>}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </main>
  );
}
