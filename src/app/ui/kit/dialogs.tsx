"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useT } from "@/i18n/client";

const CloseCtx = createContext<(() => void) | null>(null);
/** Inside a dialog: how a form closes it once it has saved. */
export const useCloseDialog = () => useContext(CloseCtx);

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} className="modal" onClose={onClose} onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="modal-box" role="document">
        <header><h2>{title}</h2><button type="button" className="icon-btn" aria-label={t("Close")} onClick={onClose}>✕</button></header>
        <CloseCtx.Provider value={onClose}>{children}</CloseCtx.Provider>
      </div>
    </dialog>
  );
}

/**
 * The "New" of a list: one button that opens the form in a dialog, in place of a box of fields that sits on the page all the time.
 * `where="top"` puts the button next to the page title (the control panel); `"inline"` leaves it where the box used to be, for pages that add several kinds of thing.
 */
export function AddDialog({ title, trigger, where = "top", tone, children }: { title: string; trigger: string; where?: "top" | "inline"; tone?: "ghost"; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [looked, setLooked] = useState(false);
  useEffect(() => { if (where === "top") setSlot(document.getElementById("cp-new")); setLooked(true); }, [where]);
  // A page without a control panel (no place for a New button at the top) keeps the button where the box used to be.
  const top = where === "top" && (!looked || !!slot);
  const button = <button type="button" className={tone === "ghost" ? "btn ghost" : "btn"} onClick={() => setOpen(true)}>{trigger}</button>;
  return (
    <>
      {top ? (slot ? createPortal(button, slot) : null) : <div className="add-inline">{button}</div>}
      {open && <Modal title={title} onClose={() => setOpen(false)}>{children}</Modal>}
    </>
  );
}

/** The ⋮ at the end of a row or next to a record's title: Edit, Delete and the like. */
export function RowMenu({ children }: { children: React.ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  // Open towards where there is room: a menu at the left edge of the page must not run off it.
  useLayoutEffect(() => {
    const m = menu.current;
    if (!open || !m) return;
    m.style.left = ""; m.style.right = "";
    const r = m.getBoundingClientRect();
    if (r.left < 8) { m.style.left = "0"; m.style.right = "auto"; }
    else if (r.right > window.innerWidth - 8) { m.style.right = "0"; m.style.left = "auto"; }
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className="rowmenu" ref={box}>
      <button type="button" className="rowmenu-btn" aria-haspopup="menu" aria-expanded={open} aria-label={t("More")} title={t("More")} onClick={() => setOpen(!open)}>⋮</button>
      {open && <div className="kebab-menu" role="menu" ref={menu}>{children}</div>}
    </div>
  );
}

/** A menu item that opens an edit form in a dialog. Put it inside a RowMenu. */
export function EditDialog({ title, label, children }: { title: string; label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" role="menuitem" className="btn menu-item" onClick={() => setOpen(true)}>{label}</button>
      {open && <Modal title={title} onClose={() => setOpen(false)}>{children}</Modal>}
    </>
  );
}

/** A menu item that runs a server action behind an "Are you sure?" (Delete, Remove). The hidden fields it needs go inside. */
export function DeleteForm({ action, label, confirm, children }: { action: (form: FormData) => void | Promise<void>; label: string; confirm: string; children?: React.ReactNode }) {
  return (
    <form action={action} className="danger" onSubmit={(e) => { if (!window.confirm(confirm)) e.preventDefault(); }}>
      {children}
      <button type="submit" role="menuitem" className="btn ghost">{label}</button>
    </form>
  );
}
