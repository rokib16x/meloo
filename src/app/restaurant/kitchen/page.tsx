import Link from "next/link";
import { listTickets } from "@modules/restaurant/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../../ui/can";
import { KitchenBoard } from "./board";

export const dynamic = "force-dynamic";

export default async function Kitchen({ searchParams }: { searchParams: Promise<{ station?: string }> }) {
  const sp = await searchParams;
  const station = sp.station === "bar" || sp.station === "kitchen" ? sp.station : undefined;
  const s = await requireSession();
  const tickets = await orNotFound(listTickets(s, { station }));
  return (
    <main>
      <h1>Kitchen</h1>
      <nav className="toolbar" aria-label="Station">
        <Link className={`btn ${station ? "ghost" : ""}`} href="/restaurant/kitchen">All</Link>
        <Link className={`btn ${station === "kitchen" ? "" : "ghost"}`} href="/restaurant/kitchen?station=kitchen">Kitchen</Link>
        <Link className={`btn ${station === "bar" ? "" : "ghost"}`} href="/restaurant/kitchen?station=bar">Bar</Link>
      </nav>
      <KitchenBoard tickets={tickets.map((t) => ({ id: t.id, number: t.number, station: t.station, status: t.status as "new", table: t.table_name ?? "Takeaway", tab: t.tab_number, minutes: Math.max(0, Math.round((Date.now() - new Date(t.created_at).getTime()) / 60000)), lines: t.lines.map((l) => ({ id: l.id, qty: l.qty, name: l.item_name, options: l.options, note: l.note, voided: l.voided })) }))} />
    </main>
  );
}
