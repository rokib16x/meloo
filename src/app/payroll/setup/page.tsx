import { listComponents } from "@modules/payroll/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { deleteComponentAction, saveComponentAction } from "../actions";
import { AddDialog, RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function PayrollSetup() {
  const s = await requireSession();
  const t = await getT();
  const [components, canEdit] = await orNotFound(Promise.all([listComponents(s, true), userCan(s, "payroll.component", "write")]));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Payroll"), href: "/payroll" }, { label: t("Setup") }]} />
      <h2>{t("Pay components")}</h2>
      <p className="muted">{t("Allowances add to pay, deductions take from it. A fixed one is a money amount per month; a percentage one is a share of the basic salary. The amount itself is set per contract.")}</p>
      <ul className="plain">{components.map((c) => (
        <li key={c.id}>{canEdit ? <Form action={saveComponentAction} submit={t("Save")} className="inline-row"><input type="hidden" name="id" value={c.id} /><input name="name" defaultValue={c.name} required />
          <select name="kind" defaultValue={c.kind}><option value="earning">{t("Allowance")}</option><option value="deduction">{t("Deduction")}</option></select>
          <select name="calc" defaultValue={c.calc}><option value="fixed">{t("Fixed amount")}</option><option value="percent">{t("Percentage of basic")}</option></select>
          <label className="inline"><input type="checkbox" name="isActive" defaultChecked={c.is_active} /> {t("In use")}</label></Form> : c.name}
          {canEdit && <RowMenu><Form action={deleteComponentAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={c.id} /></Form></RowMenu>}</li>
      ))}</ul>
      {canEdit && <AddDialog title={t("Add a component")} trigger={t("New")} where="top"><Form action={saveComponentAction} submit={t("Add a component")}>
        <label>{t("Name")}<input name="name" required /></label>
        <label>{t("Kind")}<select name="kind"><option value="earning">{t("Allowance")}</option><option value="deduction">{t("Deduction")}</option></select></label>
        <label>{t("How it is worked out")}<select name="calc"><option value="fixed">{t("Fixed amount")}</option><option value="percent">{t("Percentage of basic")}</option></select></label>
      </Form></AddDialog>}
    </main>
  );
}
