"use client";

import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";
import { advanceAction } from "../actions";

export interface BoardTicket {
  id: string; number: string; station: string; status: "new" | "preparing" | "ready"; table: string; tab: string; minutes: number;
  lines: { id: string; qty: string; name: string; options: string | null; note: string | null; voided: boolean }[];
}

const NEXT = { new: "Start", preparing: "Ready", ready: "Served" } as const;

export function KitchenBoard({ tickets }: { tickets: BoardTicket[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  // The screen stays current without anyone touching it: refresh every few seconds while it is visible.
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) router.refresh(); }, 6000);
    return () => clearInterval(t);
  }, [router]);
  const cols: BoardTicket["status"][] = ["new", "preparing", "ready"];
  return (
    <div className="kds">
      {cols.map((c) => (
        <section key={c} className="kds-col" aria-label={c}>
          <h2>{c === "new" ? "New" : c === "preparing" ? "Preparing" : "Ready"} <span className="badge">{tickets.filter((t) => t.status === c).length}</span></h2>
          {tickets.filter((t) => t.status === c).map((t) => (
            <article key={t.id} className={`kds-ticket ${t.minutes >= 15 && c !== "ready" ? "late" : ""}`}>
              <header><strong>{t.table}</strong><span className="muted">{t.number} · {t.station} · {t.minutes} min</span></header>
              <ul>{t.lines.map((l) => <li key={l.id} className={l.voided ? "voided" : ""}><span className="num">{Number(l.qty)}×</span> {l.name}{l.options && <span className="muted"> — {l.options}</span>}{l.note && <em> “{l.note}”</em>}{l.voided && <span className="badge bad" style={{ marginLeft: 6 }}>void</span>}</li>)}</ul>
              <button className="btn lg" type="button" disabled={pending} onClick={() => start(async () => { await advanceAction(t.id); router.refresh(); })}>{NEXT[t.status]}</button>
            </article>
          ))}
          {tickets.filter((t) => t.status === c).length === 0 && <p className="muted">Nothing here.</p>}
        </section>
      ))}
    </div>
  );
}
