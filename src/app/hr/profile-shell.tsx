"use client";

import { useActionState, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import type { Result } from "../ui/result";

type Tab = { key: string; label: string };

/** Shrinks a chosen picture to a small square so it fits in the record. */
function shrink(file: File, side = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = c.height = side;
      const g = c.getContext("2d")!;
      const m = Math.min(img.width, img.height);
      g.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, side, side);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => reject(new Error("bad image"));
    img.src = url;
  });
}

/** The employee profile: a header (picture, name, work contact), tabs below it, and one Save for all of it. Panels are `<section data-panel="…">`; the Resume panel sits outside the form. */
export function ProfileShell({ action, tabs, header, children, after, canEdit, initialPhoto, name, submit }: {
  action: (p: Result, f: FormData) => Promise<Result>;
  tabs: Tab[];
  header: React.ReactNode;
  children: React.ReactNode;
  after?: React.ReactNode;
  canEdit: boolean;
  initialPhoto: string | null;
  name: string;
  submit: string;
}) {
  const t = useT();
  const [tab, setTab] = useState(tabs[0]!.key);
  const [photo, setPhoto] = useState<string | null>(initialPhoto);
  const [changed, setChanged] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const [state, run, pending] = useActionState<Result, FormData>(action, undefined);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    try { setPhoto(await shrink(f)); setChanged(true); setPhotoError(""); } catch { setPhotoError(t("Choose a picture file.")); }
  };
  return (
    <div className="profile" data-tab={tab}>
      <form action={run}>
        <fieldset disabled={!canEdit} className="profile-fields">
          <div className="profile-head">
            <div className="profile-photo">
              {photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photo} alt={name} />
              ) : (
                <button type="button" className="photo-empty" disabled={!canEdit} onClick={() => file.current?.click()} aria-label={t("Add a photo")}>
                  <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.4" /></svg>
                  <span>{t("Add a photo")}</span>
                </button>
              )}
              {canEdit && photo && (
                <div className="photo-tools">
                  <button type="button" className="btn ghost small" onClick={() => file.current?.click()}>{t("Change")}</button>
                  <button type="button" className="btn ghost small" onClick={() => { setPhoto(null); setChanged(true); }}>{t("Remove")}</button>
                </div>
              )}
              <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => void pick(e.target.files?.[0])} />
              {changed && <input type="hidden" name="photo" value={photo ?? ""} />}
              {photoError && <p className="badge bad msg">{photoError}</p>}
            </div>
            <div className="profile-main">{header}</div>
          </div>
          <div className="tabs" role="tablist">
            {tabs.map((x) => <button key={x.key} type="button" role="tab" aria-selected={tab === x.key} className={tab === x.key ? "on" : ""} onClick={() => setTab(x.key)}>{x.label}</button>)}
          </div>
          {children}
        </fieldset>
        {canEdit && (
          <div className="profile-save">
            <button className="btn" type="submit" disabled={pending}>{pending ? t("Saving…") : submit}</button>
            {state && <span role="status" className={`badge ${state.ok ? "ok" : "bad"}`}>{t(state.message)}</span>}
          </div>
        )}
      </form>
      {after}
    </div>
  );
}
