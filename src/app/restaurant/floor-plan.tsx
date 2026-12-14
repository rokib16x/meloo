"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useT } from "@/i18n/client";
import { Form } from "../ui/form";
import { Modal } from "../ui/kit/dialogs";
import { DEPT_COLORS as COLORS } from "../hr/departments/colors";
import { addTableToFloorAction, archiveTableAction, deleteFloorAction, moveAction, openTabAction, saveFloorAction, saveLayoutAction, saveTableAction } from "./actions";

export interface PlanTable {
  id: string; name: string; seats: number; shape: "square" | "round"; color: number; x: number; y: number; w: number; h: number; floorId: string | null;
  tab: { id: string; items: number; total: string; openedAt: string; guests: number } | null;
}
interface Props {
  floors: { id: string; name: string }[];
  tables: PlanTable[];
  takeaways: { id: string; number: string; total: string }[];
  outletId: string;
  canEdit: boolean;
}

const SNAP = 10;
const snap = (n: number) => Math.max(0, Math.round(n / SNAP) * SNAP);
const elapsed = (iso: string, now: number) => {
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}'` : `${m}'`;
};

/** Little seats around a table, one for each place, so a table shows how many it seats at a glance. */
function chairs(seats: number, shape: "square" | "round", w: number, h: number): { x: number; y: number }[] {
  const n = Math.min(seats, 14);
  if (shape === "round") return Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2 - Math.PI / 2; return { x: w / 2 + Math.cos(a) * (w / 2 + 7), y: h / 2 + Math.sin(a) * (h / 2 + 7) }; });
  const top = Math.ceil(n / 2), bottom = n - top;
  const row = (k: number, y: number) => Array.from({ length: k }, (_, i) => ({ x: ((i + 1) * w) / (k + 1), y }));
  return [...row(top, -7), ...row(bottom, h + 7)];
}

/** The floor: tables where they stand, free ones outlined, busy ones filled with what is on them. Managers can switch to edit mode and drag, reshape and add tables. */
export function FloorPlan({ floors, tables, takeaways, outletId, canEdit }: Props) {
  const t = useT();
  const router = useRouter();
  const [floorId, setFloorId] = useState<string | null>(floors[0]?.id ?? null);
  const [editing, setEditing] = useState(false);
  const [moved, setMoved] = useState<Record<string, { x: number; y: number }>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [seating, setSeating] = useState<PlanTable | null>(null);
  const [floorDialog, setFloorDialog] = useState<"new" | "rename" | null>(null);
  const [msg, setMsg] = useState("");
  const [now, setNow] = useState(0);
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  // Viewing: pull a busy table onto a free one to move its tab there.
  const xfer = useRef<{ tabId: string; fromId: string; label: string; x0: number; y0: number; active: boolean } | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number; label: string; over: string | null } | null>(null);
  const justDragged = useRef(false);
  useEffect(() => { setNow(Date.now()); const i = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(i); }, []);

  const here = useMemo(() => tables.filter((x) => (floors.length === 0 ? true : x.floorId === floorId)), [tables, floors.length, floorId]);
  const pos = (x: PlanTable) => moved[x.id] ?? { x: x.x, y: x.y };
  const height = Math.max(440, ...here.map((x) => pos(x).y + x.h + 40));
  const width = Math.max(900, ...here.map((x) => pos(x).x + x.w + 40));
  const sel = tables.find((x) => x.id === selected) ?? null;
  const dirty = Object.keys(moved).length > 0;

  const down = (e: React.PointerEvent, tb: PlanTable) => {
    if (!editing) {
      if (tb.tab) { xfer.current = { tabId: tb.tab.id, fromId: tb.id, label: tb.name, x0: e.clientX, y0: e.clientY, active: false }; try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* no active pointer (a script, not a hand): dragging still works without capture */ } }
      return;
    }
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* as above */ }
    const p = pos(tb);
    drag.current = { id: tb.id, dx: e.clientX - p.x, dy: e.clientY - p.y };
    setSelected(tb.id);
  };
  const move = (e: React.PointerEvent) => {
    const x = xfer.current;
    if (x) {
      if (!x.active && Math.hypot(e.clientX - x.x0, e.clientY - x.y0) > 8) x.active = true;
      if (x.active) {
        const over = document.elementsFromPoint(e.clientX, e.clientY).map((n) => (n as HTMLElement).closest?.<HTMLElement>(".ptable[data-free]")).find((n) => n && n.dataset.id !== x.fromId)?.dataset.id ?? null;
        setGhost({ x: e.clientX, y: e.clientY, label: x.label, over });
      }
      return;
    }
    const d = drag.current;
    if (!d) return;
    setMoved((m) => ({ ...m, [d.id]: { x: snap(e.clientX - d.dx), y: snap(e.clientY - d.dy) } }));
  };
  const up = async () => {
    drag.current = null;
    const x = xfer.current;
    xfer.current = null;
    if (!x || !x.active) return;
    justDragged.current = true;
    setTimeout(() => { justDragged.current = false; }, 50);
    const target = ghost?.over ?? null;
    setGhost(null);
    if (!target) return;
    const to = tables.find((y) => y.id === target);
    if (!to || !window.confirm(t("Move the tab from {a} to {b}?", { a: x.label, b: to.name }))) return;
    const r = await moveAction(x.tabId, target);
    if (r.ok) router.refresh(); else flash(r.message ?? "");
  };
  const tidy = async () => {
    const list = here.slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const items = list.map((tb, i) => ({ id: tb.id, x: 30 + (i % 6) * 150, y: 30 + Math.floor(i / 6) * 150 }));
    const r = await saveLayoutAction(items);
    if (r?.ok) { setMoved({}); router.refresh(); } else flash(r?.message ?? "");
  };

  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(""), 2500); };
  const saveAll = async () => {
    const items = Object.entries(moved).map(([id, p]) => ({ id, x: p.x, y: p.y }));
    const r = await saveLayoutAction(items);
    flash(r?.message ?? "");
    if (r?.ok) { setMoved({}); router.refresh(); }
  };
  const edit = async (id: string, patch: Parameters<typeof saveTableAction>[1]) => {
    const r = await saveTableAction(id, patch);
    if (r?.ok) router.refresh(); else flash(r?.message ?? "");
  };
  const add = async () => {
    const n = tables.length + 1;
    const r = await addTableToFloorAction(outletId, floorId, String(n), 4);
    if (r?.ok) router.refresh(); else flash(r?.message ?? "");
  };
  const remove = async (id: string) => {
    if (!window.confirm(t("Remove this table from the floor?"))) return;
    const r = await archiveTableAction(id);
    if (r?.ok) { setSelected(null); router.refresh(); } else flash(r?.message ?? "");
  };

  return (
    <div className="floorplan">
      <div className="floorbar">
        <Form action={openTabAction} submit={`+ ${t("New takeaway")}`} className="floorbar-new"><input type="hidden" name="outletId" value={outletId} /><input type="hidden" name="guests" value="1" /></Form>
        <div className="floortabs" role="tablist">
          {floors.map((f) => <button key={f.id} role="tab" aria-selected={f.id === floorId} className={f.id === floorId ? "on" : ""} onClick={() => { setFloorId(f.id); setSelected(null); }}>{f.name}</button>)}
          {canEdit && editing && <button className="floortab-add" onClick={() => setFloorDialog("new")} aria-label={t("Add a floor")} title={t("Add a floor")}>+</button>}
        </div>
        <div className="floorbar-end">
          {msg && <span className="muted">{msg}</span>}
          {editing && dirty && <button className="btn" onClick={saveAll}>{t("Save layout")}</button>}
          {canEdit && <button className={`btn ghost${editing ? " on" : ""}`} onClick={() => { setEditing(!editing); setSelected(null); if (editing) setMoved({}); }}>{editing ? t("Done") : t("Edit floor")}</button>}
        </div>
      </div>

      {takeaways.length > 0 && (
        <div className="floor-takeaways">
          <span className="muted">{t("Takeaway and counter")}</span>
          {takeaways.map((x) => <Link key={x.id} href={`/restaurant/tabs/${x.id}`} className="chip">{x.number} · {x.total}</Link>)}
        </div>
      )}

      <div className="plan-wrap">
        <div className={`plan${editing ? " editing" : ""}`}><div className="plan-canvas" style={{ height, width }} onPointerMove={move} onPointerUp={up} onPointerLeave={up} onClick={(e) => { if (e.target === e.currentTarget) setSelected(null); }}>
          {here.length === 0 && <p className="plan-empty muted">{floors.length === 0 && canEdit ? t("No floors yet. Use Edit floor to add one.") : t("No tables on this floor yet.")}{canEdit && !editing ? ` ${t("Use Edit floor to add some.")}` : ""}</p>}
          {here.map((tb) => {
            const p = pos(tb);
            const busy = !!tb.tab;
            const color = COLORS[tb.color] ?? COLORS[1]!;
            return (
              <button
                key={tb.id} type="button"
                className={`ptable${busy ? " busy" : ""}${tb.shape === "round" ? " round" : ""}${selected === tb.id ? " sel" : ""}${ghost?.over === tb.id ? " drop" : ""}`}
                data-id={tb.id} data-free={busy ? undefined : ""}
                style={{ left: p.x, top: p.y, width: tb.w, height: tb.h, ["--tc" as string]: color }}
                onPointerDown={(e) => down(e, tb)}
                onClick={() => { if (editing || justDragged.current) return; if (tb.tab) router.push(`/restaurant/tabs/${tb.tab.id}`); else setSeating(tb); }}
                aria-label={`${tb.name}, ${t("{n} seats", { n: tb.seats })}`}
              >
                {chairs(tb.seats, tb.shape, tb.w, tb.h).map((c, i) => <i key={i} className="chair" style={{ left: c.x - 5, top: c.y - 5 }} />)}
                <b>{tb.name}</b>
                {busy && tb.tab && <>
                  {tb.tab.items > 0 && <span className="ptable-badge">{tb.tab.items}</span>}
                  <span className="ptable-total">{tb.tab.total}</span>
                  {now > 0 && <span className="ptable-time">{elapsed(tb.tab.openedAt, now)}</span>}
                </>}
                {!busy && <small>{t("{n} seats", { n: tb.seats })}</small>}
              </button>
            );
          })}
        </div></div>

        {editing && (
          <aside className="plan-side">
            <div className="plan-side-row"><button className="btn" onClick={add}>+ {t("Add table")}</button><button className="btn ghost small" onClick={() => void tidy()}>{t("Tidy up")}</button></div>
            {floorId && (
              <div className="plan-side-row">
                <button className="btn ghost small" onClick={() => setFloorDialog("rename")}>{t("Rename floor")}</button>
                <Form action={deleteFloorAction} submit={t("Delete floor")} className="" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={floorId} /></Form>
              </div>
            )}
            {sel ? (
              <div className="plan-edit">
                <h3>{t("Table")} {sel.name}</h3>
                <label>{t("Name")}<input key={sel.id + "n"} defaultValue={sel.name} maxLength={40} onBlur={(e) => { if (e.target.value && e.target.value !== sel.name) void edit(sel.id, { name: e.target.value }); }} /></label>
                <label>{t("Seats")}<input key={sel.id + "s"} type="number" min={1} max={100} defaultValue={sel.seats} onBlur={(e) => { const n = Number(e.target.value); if (n >= 1 && n !== sel.seats) void edit(sel.id, { seats: n }); }} /></label>
                <div className="plan-edit-row">
                  <button className={`btn ghost small${sel.shape === "square" ? " on" : ""}`} onClick={() => void edit(sel.id, { shape: "square" })}>{t("Square")}</button>
                  <button className={`btn ghost small${sel.shape === "round" ? " on" : ""}`} onClick={() => void edit(sel.id, { shape: "round" })}>{t("Round")}</button>
                </div>
                <div className="plan-edit-row">
                  <button className="btn ghost small" onClick={() => void edit(sel.id, { width: Math.max(50, sel.w - 20) })}>{t("Narrower")}</button>
                  <button className="btn ghost small" onClick={() => void edit(sel.id, { width: Math.min(400, sel.w + 20) })}>{t("Wider")}</button>
                  <button className="btn ghost small" onClick={() => void edit(sel.id, { height: Math.max(50, sel.h - 20) })}>{t("Shorter")}</button>
                  <button className="btn ghost small" onClick={() => void edit(sel.id, { height: Math.min(400, sel.h + 20) })}>{t("Taller")}</button>
                </div>
                <div className="swatches" role="radiogroup" aria-label={t("Colour")}>
                  {COLORS.map((c, i) => <button key={i} type="button" role="radio" aria-checked={sel.color === i} className={`swatch-btn${sel.color === i ? " on" : ""}`} style={{ background: c }} onClick={() => void edit(sel.id, { color: i })} aria-label={`${t("Colour")} ${i + 1}`} />)}
                </div>
                <button className="btn ghost small danger-btn" onClick={() => void remove(sel.id)}>{t("Remove table")}</button>
              </div>
            ) : <p className="muted">{t("Drag a table to move it. Click one to change it.")}</p>}
          </aside>
        )}
      </div>

      {ghost && <div className="floor-ghost" style={{ left: ghost.x + 12, top: ghost.y + 12 }}>{ghost.label} → {ghost.over ? tables.find((x) => x.id === ghost.over)?.name : "…"}</div>}

      {seating && (
        <Modal title={`${t("Table")} ${seating.name}`} onClose={() => setSeating(null)}>
          <Form action={openTabAction} submit={t("Seat guests")}>
            <input type="hidden" name="outletId" value={outletId} /><input type="hidden" name="tableId" value={seating.id} />
            <label>{t("Guests")}<input name="guests" type="number" min={1} max={seating.seats * 3} defaultValue={Math.min(2, seating.seats)} autoFocus /></label>
            <p className="muted">{t("{n} seats", { n: seating.seats })}</p>
          </Form>
        </Modal>
      )}
      {floorDialog && (
        <Modal title={floorDialog === "new" ? t("Add a floor") : t("Rename floor")} onClose={() => setFloorDialog(null)}>
          <Form action={saveFloorAction} submit={t("Save")}>
            {floorDialog === "rename" && floorId && <input type="hidden" name="id" value={floorId} />}
            {floorDialog === "new" && <input type="hidden" name="outletId" value={outletId} />}
            <label>{t("Name")}<input name="name" required maxLength={40} defaultValue={floorDialog === "rename" ? floors.find((f) => f.id === floorId)?.name : ""} placeholder={t("e.g. Patio, Upstairs")} /></label>
          </Form>
        </Modal>
      )}
    </div>
  );
}
