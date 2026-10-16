"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/i18n/client";

/**
 * The "+" at the top of a board column: opens a one-line form right there. `action` is a server action taking the form's fields
 * (plus whatever hidden `fields` the column adds, like its stage) and returning `{ ok }`. A refused add keeps the form open and shows why.
 */
export function QuickAdd({ action, fields, placeholder, extra }: { action: (f: FormData) => Promise<{ ok: boolean; message?: string }>; fields: Record<string, string>; placeholder: string; extra?: ReactNode }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  if (!open) return <button type="button" className="kplus" aria-label={t("Quick add")} title={t("Quick add")} onClick={() => setOpen(true)}>+</button>;
  return (
    <form
      className="kquick"
      action={(f) => start(async () => {
        const r = await action(f);
        if (!r.ok) return setError(r.message ?? t("Could not add."));
        setError("");
        setOpen(false);
        router.refresh();
      })}
    >
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <input name="name" placeholder={placeholder} required autoFocus aria-label={placeholder} />
      {extra}
      {error && <span className="badge bad msg" role="alert">{error}</span>}
      <span className="kquick-row">
        <button className="btn" disabled={pending}>{t("Add")}</button>
        <button type="button" className="btn ghost" onClick={() => { setOpen(false); setError(""); }}>{t("Cancel")}</button>
      </span>
    </form>
  );
}

/** Stars on a card that set the priority with one click. Clicking the star that is already the top one clears it. */
export function StarPick({ value, action, id, disabled }: { value: number; action: (id: string, priority: number) => Promise<{ ok: boolean }>; id: string; disabled?: boolean }) {
  const t = useT();
  const router = useRouter();
  const [v, setV] = useState(value);
  const [, start] = useTransition();
  return (
    <span className="stars" role="group" aria-label={t("Priority")}>
      {[1, 2, 3].map((n) => (
        <button
          key={n}
          type="button"
          disabled={disabled}
          className={n <= v ? "on" : ""}
          aria-label={`${n}`}
          onClick={(e) => {
            e.preventDefault();
            const next = v === n ? n - 1 : n;
            setV(next);
            start(async () => { const r = await action(id, next); if (!r.ok) setV(value); router.refresh(); });
          }}
        >{n <= v ? "★" : "☆"}</button>
      ))}
    </span>
  );
}
