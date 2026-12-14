import Link from "next/link";
import { dispensingRegister } from "@modules/pharmacy/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../../ui/can";
import { when } from "../../ui/time";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Log({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; controlled?: string }> }) {
  const sp = await searchParams;
  const t = await getT();
  const s = await requireSession();
  const today = new Date().toISOString().slice(0, 10);
  const from = sp.from || today.slice(0, 8) + "01";
  const to = sp.to || today;
  const rows = await orNotFound(dispensingRegister(s, { from, to, controlledOnly: sp.controlled === "1" }));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Dispensing log") }]} />
      <form className="toolbar" action="/pharmacy/log">
        <label>{t("From")} <input type="date" name="from" defaultValue={from} /></label>
        <label>{t("To")} <input type="date" name="to" defaultValue={to} /></label>
        <label className="checks"><span><input type="checkbox" name="controlled" value="1" defaultChecked={sp.controlled === "1"} /> {t("Controlled only")}</span></label>
        <button className="btn ghost" type="submit">{t("Show")}</button>
      </form>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("When")}</th><th>{t("Prescription")}</th><th>{t("Patient")}</th><th>{t("Prescriber")}</th><th>{t("Medicine")}</th><th style={right}>{t("Qty")}</th><th>{t("Batch")}</th><th>{t("Handed over by")}</th><th>{t("Receipt")}</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}><td>{when(r.dispensed_at)}</td><td>{r.rx_number}</td><td>{r.patient_name}</td><td>{r.prescriber_name}{r.prescriber_reg ? ` (${r.prescriber_reg})` : ""}</td>
              <td>{r.product_name} {r.schedule === "controlled" && <span className="badge warn">{t("controlled")}</span>}</td><td className="num" style={right}>{Number(r.qty)}</td><td>{r.batches}</td><td>{r.pharmacist}</td><td>{r.receipt}</td></tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={9} className="muted">{t("Nothing dispensed in this period.")}</td></tr>}
        </tbody>
      </table></div>
      <p className="muted">{t("A refund shows as a negative quantity.")} <Link href="/inventory/expiry">{t("Batches near expiry")}</Link> {t("are in Inventory.")}</p>
    </main>
  );
}
