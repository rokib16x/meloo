"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";

/**
 * Makes a server-rendered board draggable. Cards carry `data-card` (their id), columns carry `data-col` (the stage id).
 * Dropping a card on another column tells the server and reloads the board; if the server refuses, the card simply stays where it was.
 * Without JavaScript the arrows on each card still work, so this only adds to the board.
 */
export function KanbanDnd({ move, children }: { move: (id: string, columnId: string) => Promise<{ ok: boolean }>; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let dragging: HTMLElement | null = null;
    const card = (t: EventTarget | null) => (t as HTMLElement | null)?.closest<HTMLElement>("[data-card]") ?? null;
    const col = (t: EventTarget | null) => (t as HTMLElement | null)?.closest<HTMLElement>("[data-col]") ?? null;
    const clear = () => el.querySelectorAll(".kcol.over").forEach((c) => c.classList.remove("over"));

    const start = (e: DragEvent) => {
      const c = card(e.target);
      if (!c) return;
      dragging = c;
      e.dataTransfer?.setData("text/plain", c.dataset.card ?? "");
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
      requestAnimationFrame(() => c.classList.add("dragging"));
    };
    const end = () => {
      dragging?.classList.remove("dragging");
      dragging = null;
      clear();
    };
    const over = (e: DragEvent) => {
      const c = col(e.target);
      if (!dragging || !c) return;
      e.preventDefault();
      clear();
      c.classList.add("over");
    };
    const drop = async (e: DragEvent) => {
      const c = col(e.target);
      const d = dragging;
      if (!d || !c) return;
      e.preventDefault();
      const to = c.dataset.col ?? "";
      const from = d.closest<HTMLElement>("[data-col]");
      end();
      if (!to || from === c) return;
      d.classList.add("moving"); // React owns these nodes, so the card is only dimmed until the refreshed board arrives
      try {
        const r = await move(d.dataset.card ?? "", to);
        if (!r.ok) throw new Error("refused");
      } catch {
        /* the board goes back to what the server holds */
      }
      router.refresh();
    };

    el.addEventListener("dragstart", start);
    el.addEventListener("dragend", end);
    el.addEventListener("dragover", over);
    el.addEventListener("drop", drop);
    return () => {
      el.removeEventListener("dragstart", start);
      el.removeEventListener("dragend", end);
      el.removeEventListener("dragover", over);
      el.removeEventListener("drop", drop);
    };
  }, [move, router]);

  return <div className="kanban" ref={root}>{children}</div>;
}
