import Link from "next/link";
import { listTickets } from "@modules/restaurant/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../../ui/can";
import { KitchenBoard } from "./board";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function Kitchen({ searchParams }: { searchParams: Promise<{ station?: string }> }) {
  const sp = await searchParams;
  const station = sp.station === "bar" || sp.station === "kitchen" ? sp.station : undefined;
  const s = await requireSession();
  const t = await getT();
  const tickets = await orNotFound(listTickets(s, { station }));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Kitchen") }]} />
      <nav className="toolbar" aria-label={t("Station")}>
        <Link className={`btn ${station ? "ghost" : ""}`} href="/restaurant/kitchen">{t("All")}</Link>
        <Link className={`btn ${station === "kitchen" ? "" : "ghost"}`} href="/restaurant/kitchen?station=kitchen">{t("Kitchen")}</Link>
        <Link className={`btn ${station === "bar" ? "" : "ghost"}`} href="/restaurant/kitchen?station=bar">{t("Bar")}</Link>
      </nav>
      <KitchenBoard tickets={tickets.map((k) => ({ id: k.id, number: k.number, station: k.station, status: k.status as "new", table: k.table_name ?? t("Takeaway"), tab: k.tab_number, minutes: Math.max(0, Math.round((Date.now() - new Date(k.created_at).getTime()) / 60000)), lines: k.lines.map((l) => ({ id: l.id, qty: l.qty, name: l.item_name, options: l.options, note: l.note, voided: l.voided })) }))} />
    </main>
  );
}
