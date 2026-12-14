"use client";

import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";
import { useT } from "@/i18n/client";
import { advanceAction, dragTicketAction } from "../actions";
import { KanbanDnd } from "@/app/ui/kit/kanban-dnd";

export interface BoardTicket {
  id: string; number: string; station: string; status: "new" | "preparing" | "ready"; table: string; tab: string; minutes: number;
  lines: { id: string; qty: string; name: string; options: string | null; note: string | null; voided: boolean }[];
}

const NEXT = { new: "Start", preparing: "Ready", ready: "Served" } as const;
const STATION: Record<string, string> = { kitchen: "Kitchen", bar: "Bar" };

export function KitchenBoard({ tickets }: { tickets: BoardTicket[] }) {
  const t = useT();
  const router = useRouter();
  const [pending, start] = useTransition();
  // The screen stays current without anyone touching it: refresh every few seconds while it is visible.
  useEffect(() => {
    const iv = setInterval(() => { if (!document.hidden) router.refresh(); }, 6000);
    return () => clearInterval(iv);
  }, [router]);
  const cols: BoardTicket["status"][] = ["new", "preparing", "ready"];
  const label = (c: BoardTicket["status"]) => (c === "new" ? t("New") : c === "preparing" ? t("Preparing") : t("Ready"));
  return (
    <KanbanDnd move={dragTicketAction} className="kds-board">
      {cols.map((c) => {
        const items = tickets.filter((k) => k.status === c);
        return (
          <section key={c} className="kcol" aria-label={label(c)} data-col={c}>
            <header><b>{label(c)}</b><span>{items.length}</span></header>
            {items.map((k) => (
              <article key={k.id} className={`kcard kds-ticket ${k.minutes >= 15 && c !== "ready" ? "late" : ""}`} data-card={k.id} draggable>
                <header><strong>{k.table}</strong><span className="muted">{k.number} · {STATION[k.station] ? t(STATION[k.station]!) : k.station} · {t("{n} min", { n: k.minutes })}</span></header>
                <ul>{k.lines.map((l) => <li key={l.id} className={l.voided ? "voided" : ""}><span className="num">{Number(l.qty)}×</span> {l.name}{l.options && <span className="muted"> — {l.options}</span>}{l.note && <em> “{l.note}”</em>}{l.voided && <span className="badge">{t("voided")}</span>}</li>)}</ul>
                <button className="btn" type="button" disabled={pending} onClick={() => start(async () => { await advanceAction(k.id); router.refresh(); })}>{t(NEXT[k.status])}</button>
              </article>
            ))}
            {items.length === 0 && <p className="muted">{t("Nothing here.")}</p>}
          </section>
        );
      })}
    </KanbanDnd>
  );
}
