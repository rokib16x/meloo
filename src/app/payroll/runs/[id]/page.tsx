import Link from "next/link";
import { notFound } from "next/navigation";
import { listRuns, listSlips } from "@modules/payroll/service";
import { listJournals } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { StatusBar } from "../../../ui/page-header";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { Chatter } from "../../../ui/kit/chatter";
import { confirmRunAction, deleteRunAction, payRunAction, recomputeRunAction } from "../../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const run = (await listRuns(s).catch(() => [])).find((r) => r.id === id);
  if (!run) notFound();
  const [slips, canConfirm, canPay, canEdit, journals] = await Promise.all([listSlips(s, { runId: id }), userCan(s, "payroll.run", "confirm"), userCan(s, "payroll.run", "pay"), userCan(s, "payroll.run", "write"), listJournals(s).catch(() => [])]);
  const idField = <input type="hidden" name="id" value={id} />;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Payroll"), href: "/payroll" }, { label: t("Pay runs"), href: "/payroll/runs" }, { label: run.month.slice(0, 7) }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {canEdit && run.status === "draft" && <Form action={recomputeRunAction} submit={t("Work out again")} className="">{idField}</Form>}
          {canConfirm && run.status === "draft" && <Form action={confirmRunAction} submit={t("Confirm run")} className="">{idField}</Form>}
          {canPay && run.status === "confirmed" && <Form action={payRunAction} submit={t("Mark as paid")} className="inline-row">{idField}
            <select name="journalId" aria-label={t("Pay from")}>{journals.filter((j) => j.kind === "bank" || j.kind === "cash").map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select><input type="date" name="date" defaultValue={new Date().toISOString().slice(0, 10)} /></Form>}
          {canEdit && run.status === "draft" && <RowMenu><Form action={deleteRunAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}>{idField}</Form></RowMenu>}
        </div><StatusBar steps={[{ key: "draft", label: t("Draft") }, { key: "confirmed", label: t("Confirmed") }, { key: "paid", label: t("Paid") }]} current={run.status} /></div>
      </ControlPanel>
      <p className="lead">{run.number ?? t("Draft")} · {t("{n} payslips", { n: run.slips })} · {t("gross {gross}, deductions {deductions}, net {net}", { gross: run.gross, deductions: run.deductions, net: run.net })}</p>
      <div className="rec">
        <div className="scroll"><table className="data">
          <thead><tr><th>{t("Employee")}</th><th className="num">{t("Basic")}</th><th className="num">{t("Earnings")}</th><th className="num">{t("Unpaid leave")}</th><th className="num">{t("Deductions")}</th><th className="num">{t("Net pay")}</th></tr></thead>
          <tbody>{slips.map((x) => <tr key={x.id}><td><Link href={`/payroll/slips/${x.id}`}>{x.employee_name}</Link></td><td className="num">{x.basic}</td><td className="num">{x.earnings}</td><td className="num">{x.unpaid_deduction}</td><td className="num">{x.deductions}</td><td className="num"><b>{x.net}</b></td></tr>)}</tbody>
        </table></div>
        <Chatter session={s} entity="payroll.run" recordId={id} />
      </div>
    </main>
  );
}
