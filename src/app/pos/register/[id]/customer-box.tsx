"use client";

import { useEffect, useState } from "react";
import { useT } from "@/i18n/client";
import { addMemberAction, customerByPhoneAction } from "../../actions";

export interface Member { id: string; name: string }

/** Customer by phone number: a known number picks the member, an unknown one offers to add them. Leaving it empty is a walk-in sale. */
export function CustomerBox({ value, onChange }: { value: Member | null; onChange: (m: Member | null) => void }) {
  const t = useT();
  const [phone, setPhone] = useState("");
  const [state, setState] = useState<"idle" | "looking" | "none">("idle");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (value || phone.replace(/\D/g, "").length < 5) { setState("idle"); return; }
    let live = true;
    setState("looking");
    const timer = setTimeout(async () => {
      const m = await customerByPhoneAction(phone);
      if (!live) return;
      if (m) { onChange(m); setPhone(""); setState("idle"); } else setState("none");
    }, 400);
    return () => { live = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone, value]);

  const add = async () => {
    setBusy(true); setError("");
    const r = await addMemberAction(name, phone);
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    onChange({ id: r.id, name: r.name }); setPhone(""); setName(""); setState("idle");
  };

  if (value) {
    return <div className="cbox has"><span><small className="muted">{t("Customer")}</small><strong>{value.name}</strong></span><button type="button" className="btn ghost small" onClick={() => onChange(null)}>{t("Change")}</button></div>;
  }
  return (
    <div className="cbox">
      <label className="till-tender">{t("Customer phone number")}
        <input type="tel" inputMode="tel" autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t("Optional: finds or adds the member")} />
      </label>
      {state === "looking" && <p className="muted">{t("Looking…")}</p>}
      {state === "none" && (
        <div className="cbox-new">
          <p className="muted">{t("No member with this number. Add them?")}</p>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("Name")} maxLength={200} aria-label={t("Name")} />
          <button type="button" className="btn small" disabled={busy || !name.trim()} onClick={() => void add()}>{t("Add member")}</button>
          {error && <p role="alert" className="badge bad msg">{error}</p>}
        </div>
      )}
    </div>
  );
}
