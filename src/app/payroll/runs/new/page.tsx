import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { createRunAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function NewRun() {
  const t = await getT();
  return (
    <main style={{ maxWidth: 520 }}>
      <ControlPanel crumbs={[{ label: t("Payroll"), href: "/payroll" }, { label: t("Pay runs"), href: "/payroll/runs" }, { label: t("New pay run") }]} />
      <p className="muted">{t("Every employee with a contract covering the month gets a payslip. Check them, then confirm the run.")}</p>
      <div className="card"><Form action={createRunAction} submit={t("Prepare payslips")}><label>{t("Month")}<input type="month" name="month" required defaultValue={new Date().toISOString().slice(0, 7)} /></label></Form></div>
    </main>
  );
}
