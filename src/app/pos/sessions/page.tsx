import Link from "next/link";
import { listSessions } from "@modules/pos/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../../ui/can";
import { when } from "../../ui/time";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Sessions() {
  const s = await requireSession();
  const t = await getT();
  const rows = await orNotFound(listSessions(s, { limit: 200 }));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Point of sale"), href: "/pos" }, { label: t("Sessions") }]} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Shift")}</th><th>{t("Register")}</th><th>{t("Opened")}</th><th>{t("Closed")}</th><th>{t("Status")}</th><th style={right}>{t("Opening")}</th><th style={right}>{t("Sales")}</th><th style={right}>{t("Counted")}</th></tr></thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.id}>
              <td><Link href={`/pos/shifts/${x.id}`}>{x.number}</Link></td><td>{x.register_name}</td><td>{when(x.opened_at)}</td><td>{x.closed_at ? when(x.closed_at) : "—"}</td>
              <td><span className={`badge ${x.status === "open" ? "ok" : ""}`}>{x.status === "open" ? t("open") : t("closed")}</span></td>
              <td className="num" style={right}>{x.opening_cash}</td><td className="num" style={right}>{x.sales_total}</td><td className="num" style={right}>{x.counted_cash ?? "—"}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={8} className="muted">{t("No shifts yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
