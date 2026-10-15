"use client";

import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";
import { useT } from "@/i18n/client";
import { advanceAction } from "../actions";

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
  return (
    <div className="kds">
      {cols.map((c) => (
        <section key={c} className="kds-col" aria-label={c === "new" ? t("New") : c === "preparing" ? t("Preparing") : t("Ready")}>
          <h2>{c === "new" ? t("New") : c === "preparing" ? t("Preparing") : t("Ready")} <span className="badge">{tickets.filter((k) => k.status === c).length}</span></h2>
          {tickets.filter((k) => k.status === c).map((k) => (
            <article key={k.id} className={`kds-ticket ${k.minutes >= 15 && c !== "ready" ? "late" : ""}`}>
              <header><strong>{k.table}</strong><span className="muted">{k.number} · {STATION[k.station] ? t(STATION[k.station]!) : k.station} · {t("{n} min", { n: k.minutes })}</span></header>
              <ul>{k.lines.map((l) => <li key={l.id} className={l.voided ? "voided" : ""}><span className="num">{Number(l.qty)}×</span> {l.name}{l.options && <span className="muted"> — {l.options}</span>}{l.note && <em> “{l.note}”</em>}{l.voided && <span className="badge bad" style={{ marginLeft: 6 }}>{t("void")}</span>}</li>)}</ul>
              <button className="btn lg" type="button" disabled={pending} onClick={() => start(async () => { await advanceAction(k.id); router.refresh(); })}>{t(NEXT[k.status])}</button>
            </article>
          ))}
          {tickets.filter((k) => k.status === c).length === 0 && <p className="muted">{t("Nothing here.")}</p>}
        </section>
      ))}
    </div>
  );
}
