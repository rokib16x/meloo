"use client";

import { useState } from "react";
import { useT } from "@/i18n/client";
import { Modal } from "../../../ui/kit/dialogs";

export interface LineEdit { qty: number; disc: number; price?: string; memo?: string }

/** One line's options, opened by tapping its name: quantity, discount, a different price, a note for the kitchen or the receipt, or remove it. */
export function LineOptions({ name, listPrice, value, canDiscount, onSave, onRemove, onClose }: {
  name: string; listPrice: string; value: LineEdit; canDiscount: boolean; onSave: (v: LineEdit) => void; onRemove: () => void; onClose: () => void;
}) {
  const t = useT();
  const [qty, setQty] = useState(String(value.qty));
  const [disc, setDisc] = useState(value.disc ? String(value.disc) : "");
  const [price, setPrice] = useState(value.price ?? "");
  const [memo, setMemo] = useState(value.memo ?? "");
  const q = Number(qty);
  const bad = !(q > 0) || Number(disc || 0) < 0 || Number(disc || 0) > 100 || (price !== "" && !(Number(price) >= 0));
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (bad) return;
    const p = price.trim();
    onSave({ qty: q, disc: Math.min(100, Math.max(0, Number(disc || 0))), price: p !== "" && Number(p) !== Number(listPrice) ? p : undefined, memo: memo.trim() || undefined });
    onClose();
  };
  return (
    <Modal title={name} onClose={onClose}>
      <form className="stack" onSubmit={save} style={{ padding: "16px 18px 18px" }}>
        <label>{t("Quantity")}<input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} autoFocus required /></label>
        {canDiscount && <label>{t("Discount %")}<input inputMode="decimal" value={disc} onChange={(e) => setDisc(e.target.value)} placeholder="0" /></label>}
        {canDiscount && <label>{t("Unit price")}<input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder={listPrice} /></label>}
        <label>{t("Note")}<input value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={200} placeholder={t("No onions, gift wrap…")} /></label>
        <div className="modal-actions">
          <button type="button" className="btn ghost danger" onClick={() => { onRemove(); onClose(); }}>{t("Remove line")}</button>
          <button className="btn" disabled={bad}>{t("Apply")}</button>
        </div>
      </form>
    </Modal>
  );
}
