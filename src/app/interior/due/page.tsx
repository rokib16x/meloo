import Link from "next/link";
import { dueInstallments } from "@modules/interior/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { invoiceAction } from "../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Due() {
  const s = await requireSession();
  const t = await getT();
  const rows = await orNotFound(dueInstallments(s));
  const canInvoice = await userCan(s, "interior.project", "manage");
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Installments due") }]} />
      <p className="lead">{t("Installments whose moment has come (accepted, phase finished, date reached, or handover) and have not been invoiced yet.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Project")}</th><th>{t("Client")}</th><th>{t("Installment")}</th><th>{t("Because")}</th><th style={right}>{t("Amount (before tax)")}</th><th /></tr></thead>
        <tbody>
          {rows.map((i) => (
            <tr key={i.id}>
              <td><Link href={`/interior/projects/${i.project_id}`}>{i.project_number}</Link> {i.project_name}</td><td>{i.client_name}</td><td>{i.label}</td>
              <td>{i.trigger === "acceptance" ? t("Quotation accepted") : i.trigger === "phase_done" ? t("{phase} finished", { phase: i.phase_name ?? "" }) : i.trigger === "date" ? t("Date {date}", { date: i.due_on ?? "" }) : t("Handover")}</td>
              <td className="num" style={right}><strong>{i.amount}</strong></td>
              <td>{canInvoice && <Form action={invoiceAction} submit={t("Draft invoice")} className=""><input type="hidden" name="id" value={i.id} /></Form>}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">{t("Nothing is due.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
