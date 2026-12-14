"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";

/**
 * Makes a server-rendered board draggable. Cards carry `data-card` (their id), columns carry `data-col` (the stage id).
 * Press a card and drag it: a copy follows the pointer, the stage under it lights up, and the board scrolls by itself near its edges so
 * stages that are off screen can be reached. Dropping on another stage tells the server and reloads the board; if the server refuses, the
 * card simply stays where it was. It works with a mouse, a pen, and a finger (touch: hold a card for a moment first).
 * Without JavaScript the arrows on each card still work, so this only adds to the board.
 */
export function KanbanDnd({ move, children, className = "" }: { move: (id: string, columnId: string) => Promise<{ ok: boolean }>; children: ReactNode; className?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    type Drag = { card: HTMLElement; x0: number; y0: number; x: number; y: number; ox: number; oy: number; ghost: HTMLElement | null; touch: boolean; timer: number | null; raf: number };
    let d: Drag | null = null;

    const colAt = (x: number, y: number) => {
      for (const n of document.elementsFromPoint(x, y)) {
        const c = (n as HTMLElement).closest?.<HTMLElement>("[data-col]");
        if (c && el.contains(c)) return c;
      }
      // Not exactly over a stage, but inside the board and in line with one (a short, empty stage, or the gap between two): that one.
      const b = el.getBoundingClientRect();
      if (y < b.top - 20 || y > b.bottom + 60) return null;
      for (const c of el.querySelectorAll<HTMLElement>("[data-col]")) {
        const r = c.getBoundingClientRect();
        if (x >= r.left - 6 && x <= r.right + 6) return c;
      }
      return null;
    };
    const mark = (c: HTMLElement | null) => {
      el.querySelectorAll(".kcol.over").forEach((x) => x !== c && x.classList.remove("over"));
      c?.classList.add("over");
    };
    const place = () => {
      if (!d?.ghost) return;
      d.ghost.style.transform = `translate(${d.x - d.ox}px, ${d.y - d.oy}px) rotate(1.5deg)`;
    };
    const activate = () => {
      if (!d || d.ghost) return;
      const r = d.card.getBoundingClientRect();
      const g = d.card.cloneNode(true) as HTMLElement;
      g.classList.add("kghost");
      g.removeAttribute("data-card");
      g.style.width = `${r.width}px`;
      g.style.left = "0"; g.style.top = "0";
      document.body.appendChild(g);
      d.ghost = g; d.ox = d.x0 - r.left; d.oy = d.y0 - r.top;
      d.card.classList.add("dragging");
      document.body.classList.add("kdragging");
      place();
      loop();
    };
    // While a card is held near an edge, move the board (sideways) or the page (up and down) so other stages come into reach.
    const loop = () => {
      if (!d) return;
      const b = el.getBoundingClientRect();
      const edge = 70, step = 18;
      if (d.x < b.left + edge) el.scrollLeft -= step * Math.min(1, (b.left + edge - d.x) / edge);
      else if (d.x > b.right - edge) el.scrollLeft += step * Math.min(1, (d.x - (b.right - edge)) / edge);
      if (d.y < edge) window.scrollBy(0, -step * Math.min(1, (edge - d.y) / edge));
      else if (d.y > window.innerHeight - edge) window.scrollBy(0, step * Math.min(1, (d.y - (window.innerHeight - edge)) / edge));
      mark(colAt(d.x, d.y));
      d.raf = requestAnimationFrame(loop);
    };
    const finish = (drop: boolean) => {
      const cur = d;
      if (!cur) return;
      d = null;
      if (cur.timer) clearTimeout(cur.timer);
      cancelAnimationFrame(cur.raf);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("touchmove", onTouchMove);
      const wasDragging = !!cur.ghost;
      const target = wasDragging && drop ? colAt(cur.x, cur.y) : null;
      cur.ghost?.remove();
      cur.card.classList.remove("dragging");
      document.body.classList.remove("kdragging");
      mark(null);
      if (wasDragging) {
        // The click that ends a drag must not open the card.
        const stop = (e: Event) => { e.stopPropagation(); e.preventDefault(); };
        window.addEventListener("click", stop, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 0);
      }
      const from = cur.card.closest<HTMLElement>("[data-col]");
      if (!target || target === from) return;
      cur.card.classList.add("moving"); // React owns these nodes, so the card is only dimmed until the refreshed board arrives
      void (async () => {
        try {
          const r = await move(cur.card.dataset.card ?? "", target.dataset.col ?? "");
          if (!r.ok) throw new Error("refused");
        } catch { /* the board goes back to what the server holds */ }
        router.refresh();
      })();
    };
    const onMove = (e: PointerEvent) => {
      if (!d) return;
      d.x = e.clientX; d.y = e.clientY;
      if (!d.ghost) {
        const dist = Math.hypot(d.x - d.x0, d.y - d.y0);
        if (d.touch) { if (dist > 10) finish(false); return; } // a swipe before the hold ends: let the page scroll
        if (dist > 6) activate();
      }
      place();
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    const onTouchMove = (e: TouchEvent) => { if (d?.ghost) e.preventDefault(); };
    const onDown = (e: PointerEvent) => {
      if (d || (e.pointerType === "mouse" && e.button !== 0)) return;
      const target = e.target as HTMLElement;
      const card = target.closest<HTMLElement>("[data-card]");
      if (!card || !el.contains(card) || target.closest("button, input, select, textarea, summary, label")) return;
      d = { card, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, ox: 0, oy: 0, ghost: null, touch: e.pointerType === "touch", timer: null, raf: 0 };
      if (d.touch) d.timer = window.setTimeout(activate, 280);
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("touchmove", onTouchMove, { passive: false });
    };
    // The browser's own link and image dragging would take over from ours.
    const noNative = (e: Event) => { if ((e.target as HTMLElement).closest?.("[data-card]")) e.preventDefault(); };

    el.addEventListener("pointerdown", onDown);
    el.addEventListener("dragstart", noNative);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("dragstart", noNative);
      finish(false);
    };
  }, [move, router]);

  return <div className={`kanban ${className}`.trim()} ref={root}>{children}</div>;
}
