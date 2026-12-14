import { listAdjustments, type AdjustmentRow } from "@modules/payroll/service";
import { listEmployees } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { parseSearch, termValues, type SearchSpec } from "../../ui/kit/search";
import { AddDialog, EditDialog, RowMenu } from "@/app/ui/kit/dialogs";
import { deleteAdjustmentAction, saveAdjustmentAction, setAdjustmentStateAction } from "../actions";

export const dynamic = "force-dynamic";

/**
 * Payslip adjustments: an amount added to or taken from someone's payslips, once or every month, optionally up to a total (a loan repaid in
 * instalments). Pay runs pick them up when they are worked out; paid so far counts confirmed payslips.
 */
export default async function Adjustments({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const spec: SearchSpec = {
    filters: [
      { key: "running", label: t("Running"), group: "state" }, { key: "done", label: t("Done"), group: "state" },
      { key: "once", label: t("One-off"), group: "how" }, { key: "monthly", label: t("Every month"), group: "how" },
      { key: "earning", label: t("Additions"), group: "kind" }, { key: "deduction", label: t("Deductions"), group: "kind" },
    ],
    fields: [{ key: "employee", label: t("Employee") }, { key: "name", label: t("Adjustment") }],
    groupBy: [],
    views: ["list"],
    defaults: ["running"],
  };
  const state = parseSearch(spec, raw);
  const on = (k: string) => state.filters.includes(k);
  const [all, canEdit] = await orNotFound(Promise.all([listAdjustments(s), userCan(s, "payroll.adjustment", "write")]));
  const lc = (v: string) => v.toLocaleLowerCase();
  const names = termValues(state, "employee").map(lc), what = termValues(state, "name").map(lc);
  const pick = (a: AdjustmentRow) =>
    (on("running") === on("done") || on(a.state)) && (on("once") === on("monthly") || (a.recurring ? on("monthly") : on("once"))) && (on("earning") === on("deduction") || on(a.kind))
    && (!names.length || names.some((n) => lc(a.employee_name).includes(n))) && (!what.length || what.some((n) => lc(a.name).includes(n)));
  const rows = all.filter(pick);
  const employees = canEdit ? (await listEmployees(s, { state: "active", pageSize: 500 })).rows : [];
  const form = (a?: AdjustmentRow) => (
    <Form action={saveAdjustmentAction} submit={a ? t("Save") : t("Add adjustment")}>
      {a && <input type="hidden" name="id" value={a.id} />}
      <label>{t("Employee")}<select name="employeeId" required defaultValue={a?.employee_id}>{!a && <option value="" />}{employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}{a && !employees.some((e) => e.id === a.employee_id) && <option value={a.employee_id}>{a.employee_name}</option>}</select></label>
      <label>{t("Name")}<input name="name" required maxLength={80} defaultValue={a?.name} placeholder={t("e.g. Salary advance")} /></label>
      <div className="form-2">
        <label>{t("Type")}<select name="kind" defaultValue={a?.kind ?? "deduction"}><option value="deduction">{t("Deduction")}</option><option value="earning">{t("Addition")}</option></select></label>
        <label>{t("Amount per payslip")}<input name="amount" required inputMode="decimal" defaultValue={a ? String(Number(a.amount)) : ""} /></label>
      </div>
      <div className="form-2">
        <label>{t("From the month of")}<input name="startMonth" type="month" required defaultValue={(a?.start_month ?? new Date().toISOString()).slice(0, 7)} /></label>
        <label>{t("Total (monthly only)")}<input name="total" inputMode="decimal" defaultValue={a?.total ? String(Number(a.total)) : ""} placeholder={t("No limit")} /></label>
      </div>
      <label className="inline"><input type="checkbox" name="recurring" defaultChecked={a?.recurring} /> {t("Every month, until ended or the total is reached")}</label>
      <label>{t("Note")}<textarea name="note" rows={2} maxLength={500} defaultValue={a?.note ?? ""} /></label>
    </Form>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Payslip adjustments") }]} search={{ base: "/payroll/adjustments", spec, state, placeholder: t("Search adjustments") }}
        actions={canEdit ? <AddDialog title={t("New adjustment")} trigger={t("New")} where="top">{form()}</AddDialog> : undefined} />
      {rows.length === 0 ? (
        <div className="empty-teach">
          <h3>{t("No adjustments match")}</h3>
          <p className="muted">{t("Add a one-off bonus or deduction, or a monthly one such as a loan repaid in instalments. Pay runs take them when they are worked out.")}</p>
        </div>
      ) : (
        <div className="scroll"><table className="data">
          <thead><tr><th>{t("Employee")}</th><th>{t("Adjustment")}</th><th>{t("Type")}</th><th>{t("From")}</th><th>{t("How often")}</th><th className="num">{t("Per payslip")}</th><th className="num">{t("Total")}</th><th className="num">{t("Paid")}</th><th className="num">{t("Left")}</th><th>{t("Status")}</th><th /></tr></thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id}>
                <td>{a.employee_name}</td><td>{a.name}{a.note && <span className="muted small"> · {a.note}</span>}</td>
                <td><span className={`badge ${a.kind === "earning" ? "ok" : "warn"}`}>{a.kind === "earning" ? t("Addition") : t("Deduction")}</span></td>
                <td>{a.start_month.slice(0, 7)}</td><td>{a.recurring ? t("Every month") : t("Once")}</td>
                <td className="num">{a.amount}</td><td className="num">{a.total ?? ""}</td><td className="num">{a.paid}</td><td className="num">{a.remaining ?? ""}</td>
                <td><span className={`badge ${a.state === "running" ? "info" : ""}`}>{a.state === "running" ? t("Running") : t("Done")}</span></td>
                <td>{canEdit && (
                  <RowMenu>
                    <EditDialog title={`${a.employee_name} · ${a.name}`} label={t("Edit")}>{form(a)}</EditDialog>
                    <Form action={setAdjustmentStateAction} submit={a.state === "running" ? t("End") : t("Start again")} className="" tone="ghost"><input type="hidden" name="id" value={a.id} /><input type="hidden" name="state" value={a.state === "running" ? "done" : "running"} /></Form>
                    {a.slips === 0 && <Form action={deleteAdjustmentAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={a.id} /></Form>}
                  </RowMenu>
                )}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      <p className="muted small">{t("A pay run that is still a draft takes changes here when you work it out again.")}</p>
    </main>
  );
}
