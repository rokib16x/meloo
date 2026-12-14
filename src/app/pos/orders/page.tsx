import Link from "next/link";
import { listOrders } from "@modules/pos/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../../ui/can";
import { when } from "../../ui/time";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Orders({ searchParams }: { searchParams: Promise<{ q?: string; kind?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const all = await orNotFound(listOrders(s, { limit: 500 }));
  const q = (sp.q ?? "").trim().toLowerCase();
  const kind = sp.kind === "sale" || sp.kind === "refund" ? sp.kind : undefined;
  const rows = all.filter((o) => (!kind || o.kind === kind) && (!q || `${o.number} ${o.register_name}`.toLowerCase().includes(q)));
  const link = (patch: Record<string, string | undefined>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries({ q: sp.q, kind: sp.kind, ...patch })) if (v) p.set(k, v); return p.toString() ? `/pos/orders?${p}` : "/pos/orders"; };
  return (
    <main>
      <div className="cpanel">
        <div className="cp-left"><nav className="cp-crumbs stack"><span className="cp-parents"><Link href="/pos">{t("Point of sale")}</Link></span><h1>{t("Orders")}</h1></nav></div>
        <div className="cp-mid">
          <form action="/pos/orders" className="sbar-field" role="search">
            {sp.kind && <input type="hidden" name="kind" value={sp.kind} />}
            <input name="q" defaultValue={sp.q ?? ""} placeholder={t("Search by number or register")} aria-label={t("Search")} />
          </form>
        </div>
        <div className="cp-right"><span className="pager"><span>{t("{n} orders", { n: rows.length })}</span></span></div>
      </div>
      <div className="toolbar">
        <Link href={link({ kind: undefined })} className={`chip${kind ? "" : " on"}`}>{t("All")}</Link>
        <Link href={link({ kind: "sale" })} className={`chip${kind === "sale" ? " on" : ""}`}>{t("Sales")}</Link>
        <Link href={link({ kind: "refund" })} className={`chip${kind === "refund" ? " on" : ""}`}>{t("Refunds")}</Link>
      </div>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Order")}</th><th>{t("Date")}</th><th>{t("Register")}</th><th>{t("Type")}</th><th style={right}>{t("VAT")}</th><th style={right}>{t("Total")}</th></tr></thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.id}>
              <td><Link href={`/pos/orders/${o.id}`}>{o.number}</Link></td><td>{when(o.created_at)}</td><td>{o.register_name}</td>
              <td><span className={`badge ${o.kind === "refund" ? "warn" : "ok"}`}>{o.kind === "refund" ? t("Refund") : t("Sale")}</span></td>
              <td className="num" style={right}>{o.tax_total}</td><td className="num" style={right}><b>{o.total}</b></td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">{t("No orders yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
