import Link from "next/link";
import { listLcs } from "@modules/landed_cost/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../ui/form";
import { orNotFound, userCan } from "../ui/can";
import { settleLcAction } from "./actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function LcPage() {
  const s = await requireSession();
  const t = await getT();
  const lcs = await orNotFound(listLcs(s));
  const [canOpen, canSettle] = await Promise.all([userCan(s, "landed_cost.lc", "open"), userCan(s, "landed_cost.lc", "settle")]);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Letters of credit") }]} />
      {canOpen && <p><Link className="btn" href="/imports/lc/new">{t("Open an LC")}</Link></p>}
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("LC no.")}</th><th>{t("Bank")}</th><th>{t("Order")}</th><th>{t("Opened")}</th><th style={{ textAlign: "right" }}>{t("Amount")}</th><th style={{ textAlign: "right" }}>{t("Margin")}</th><th>{t("Status")}</th><th /></tr></thead>
          <tbody>
            {lcs.map((l) => (
              <tr key={l.id}>
                <td>{l.lc_no}</td><td>{l.bank_name}</td><td>{l.po_number}</td><td>{l.opened_on}</td>
                <td className="num" style={{ textAlign: "right" }}>{l.lc_amount}</td><td className="num" style={{ textAlign: "right" }}>{l.margin_amount}</td>
                <td><span className={`badge ${l.status === "open" ? "warn" : "ok"}`}>{t(l.status)}</span></td>
                <td>{canSettle && l.status === "open" && <Form action={settleLcAction} submit={t("Settle")} className=""><input type="hidden" name="id" value={l.id} /></Form>}</td>
              </tr>
            ))}
            {lcs.length === 0 && <tr><td colSpan={8} className="muted">{t("No letters of credit yet.")}</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}
