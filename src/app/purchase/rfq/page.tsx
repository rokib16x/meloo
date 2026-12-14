import Link from "next/link";
import { listRfqs } from "@modules/purchase/rfq";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function RfqList() {
  const s = await requireSession();
  const t = await getT();
  const rows = await orNotFound(listRfqs(s));
  const canAdd = await userCan(s, "purchase.rfq", "create");
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Price requests") }]} />
      <p className="lead">{t("Ask several suppliers for a price on the same list, enter what they answer, compare, and turn the best into a draft order.")}</p>
      {canAdd && <p><Link className="btn" href="/purchase/rfq/new">{t("New price request")}</Link></p>}
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Request")}</th><th>{t("Status")}</th><th style={right}>{t("Suppliers asked")}</th><th style={right}>{t("Answered")}</th></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.id}><td><Link href={`/purchase/rfq/${r.id}`}>{r.number}</Link></td><td><span className={`badge ${r.status === "awarded" ? "ok" : r.status === "cancelled" ? "bad" : "info"}`}>{t(r.status)}</span></td><td className="num" style={right}>{r.suppliers}</td><td className="num" style={right}>{r.quoted}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={4} className="muted">{t("No price requests yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
