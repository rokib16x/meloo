import { listComponents, listContracts } from "@modules/payroll/service";
import { listEmployees } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { createContractAction, endContractAction } from "../actions";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export default async function ContractsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { employee } = await searchParams;
  const employeeId = typeof employee === "string" && UUID.test(employee) ? employee : undefined;
  const s = await requireSession();
  const t = await getT();
  const [contracts, canEdit, components] = await orNotFound(Promise.all([listContracts(s, { employeeId }), userCan(s, "payroll.contract", "create"), listComponents(s)]));
  const employees = canEdit ? (await listEmployees(s, { state: "active", pageSize: 200 })).rows : [];
  const rows = Array.from({ length: 4 });
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Payroll"), href: "/payroll" }, { label: t("Contracts") }]} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Employee")}</th><th className="num">{t("Basic")}</th><th>{t("Components")}</th><th>{t("Overtime")}</th><th>{t("From")}</th><th>{t("Until")}</th><th /></tr></thead>
        <tbody>
          {contracts.map((c) => (
            <tr key={c.id}><td>{c.employee_name}</td><td className="num">{c.basic}</td><td>{c.lines.map((l) => `${l.name} ${l.value}${l.calc === "percent" ? "%" : ""}`).join(", ")}</td><td>{c.overtime_multiplier ? `${Number(c.overtime_multiplier)}x` : "—"}</td><td>{c.start_date}</td><td>{c.end_date ?? <span className="badge ok">{t("Running")}</span>}</td>
              <td>{canEdit && !c.end_date && <Form action={endContractAction} submit={t("End")} className="inline-row"><input type="hidden" name="id" value={c.id} /><input type="date" name="endDate" required aria-label={t("Last day")} /></Form>}</td></tr>
          ))}
          {contracts.length === 0 && <tr><td colSpan={7} className="muted">{t("No contracts yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 620, marginTop: 16 }}><h3>{t("New contract")}</h3>
          <Form action={createContractAction} submit={t("Add contract")}>
            <label>{t("Employee")}<select name="employeeId" required>{employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
            <label>{t("Monthly basic salary")}<input name="basic" inputMode="decimal" required /></label>
            <label>{t("Overtime rate (empty: no overtime pay)")}<input name="overtimeMultiplier" inputMode="decimal" placeholder="2" /></label>
            <label>{t("From")}<input name="startDate" type="date" required /></label>
            <label>{t("Until (empty if open-ended)")}<input name="endDate" type="date" /></label>
            <table className="data"><thead><tr><th>{t("Component")}</th><th>{t("Amount or percentage")}</th></tr></thead>
              <tbody>{rows.map((_, i) => <tr key={i}><td><select name="componentId"><option value="" />{components.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.kind === "earning" ? t("earning") : t("deduction")}, {c.calc === "percent" ? "%" : t("amount")})</option>)}</select></td><td><input name="componentValue" inputMode="decimal" /></td></tr>)}</tbody></table>
            <label>{t("Note")}<input name="note" maxLength={500} /></label>
          </Form>
        </div>
      )}
    </main>
  );
}
