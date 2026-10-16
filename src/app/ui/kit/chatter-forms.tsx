"use client";

import { useActionState, useState } from "react";
import { useT } from "@/i18n/client";
import type { Result } from "../result";
import { logNoteAction, scheduleActivityAction } from "./chatter-actions";

/** The two buttons at the top of the conversation panel, and the small form each one opens. */
export function ChatterComposer({ entity, recordId }: { entity: string; recordId: string }) {
  const t = useT();
  const [mode, setMode] = useState<"note" | "activity" | null>(null);
  const [noteState, note, notePending] = useActionState<Result, FormData>(async (p, f) => { const r = await logNoteAction(p, f); if (r?.ok) setMode(null); return r; }, undefined);
  const [actState, act, actPending] = useActionState<Result, FormData>(async (p, f) => { const r = await scheduleActivityAction(p, f); if (r?.ok) setMode(null); return r; }, undefined);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="composer">
      <div className="composer-bar">
        <button type="button" className={`btn${mode === "note" ? "" : " ghost"}`} aria-pressed={mode === "note"} onClick={() => setMode(mode === "note" ? null : "note")}>{t("Log note")}</button>
        <button type="button" className={`btn${mode === "activity" ? "" : " ghost"}`} aria-pressed={mode === "activity"} onClick={() => setMode(mode === "activity" ? null : "activity")}>{t("Schedule activity")}</button>
      </div>
      {mode === "note" && (
        <form action={note} className="composer-form">
          <input type="hidden" name="entity" value={entity} /><input type="hidden" name="recordId" value={recordId} />
          <textarea name="body" rows={3} required maxLength={5000} placeholder={t("Write a note for your team…")} aria-label={t("Note")} />
          <button className="btn" type="submit" disabled={notePending}>{t("Add note")}</button>
          {noteState && !noteState.ok && <p role="alert" className="badge bad msg">{t(noteState.message)}</p>}
        </form>
      )}
      {mode === "activity" && (
        <form action={act} className="composer-form">
          <input type="hidden" name="entity" value={entity} /><input type="hidden" name="recordId" value={recordId} />
          <select name="kind" aria-label={t("Kind of activity")} defaultValue="todo">
            <option value="todo">{t("To-do")}</option><option value="call">{t("Call")}</option><option value="email">{t("Email")}</option><option value="meeting">{t("Meeting")}</option><option value="upload">{t("Upload a document")}</option>
          </select>
          <input name="summary" required maxLength={300} placeholder={t("What needs doing?")} aria-label={t("Summary")} />
          <input name="dueOn" type="date" required defaultValue={today} aria-label={t("Due date")} />
          <button className="btn" type="submit" disabled={actPending}>{t("Plan it")}</button>
          {actState && !actState.ok && <p role="alert" className="badge bad msg">{t(actState.message)}</p>}
        </form>
      )}
    </div>
  );
}
