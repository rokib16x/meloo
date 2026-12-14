"use client";

import { useMemo, useRef, useState } from "react";
import { useT } from "@/i18n/client";

export type PayMethod = "cash" | "card" | "mobile";
export interface PayLine { id: string; method: PayMethod; cents: number }

const fmt = (c: number) => (c / 100).toFixed(2);
const METHODS: { key: PayMethod; label: string }[] = [{ key: "cash", label: "Cash" }, { key: "card", label: "Card" }, { key: "mobile", label: "Mobile" }];
const ICON: Record<PayMethod, string> = {
  cash: "M3 7h18v10H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM6 10v.01M18 14v.01",
  card: "M3 6h18v12H3zM3 10h18M6 15h4",
  mobile: "M8 3h8v18H8zM11 18h2",
};

/**
 * The payment screen: pay with one method or several (cash and card, two cards, mobile and cash...).
 * Tap a method to add a payment for what is left; the keys change the amount of the selected one. Only cash can be more than what is due, and the rest is change.
 */
export function PayScreen({ due: base, customer, pending, error, onBack, onPay }: {
  due: number; customer: React.ReactNode; pending: boolean; error: string; onBack: () => void; onPay: (lines: PayLine[], change: number, tip: number) => void;
}) {
  const t = useT();
  const [tip, setTip] = useState(0);
  const [customTip, setCustomTip] = useState(false);
  const due = base + tip;
  const [lines, setLines] = useState<PayLine[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  // What has been typed for the selected payment; a ref so that quick presses never read an old value.
  const buf = useRef("");
  const paid = lines.reduce((n, l) => n + l.cents, 0);
  const remaining = Math.max(0, due - paid);
  const nonCash = lines.filter((l) => l.method !== "cash").reduce((n, l) => n + l.cents, 0);
  const hasCash = lines.some((l) => l.method === "cash" && l.cents > 0);
  // Card and mobile are charged exactly; only cash can come to more than what is due.
  const overNonCash = nonCash > due || (paid > due && !hasCash);
  const change = paid > due && !overNonCash ? paid - due : 0;
  const ok = due === 0 || (lines.length > 0 && paid >= due && !overNonCash);
  const names: Record<PayMethod, string> = { cash: t("Cash"), card: t("Card"), mobile: t("Mobile") };

  const add = (m: PayMethod) => {
    const id = crypto.randomUUID();
    // The first payment is pre-filled with everything that is left; a later one with the rest.
    setLines((ls) => [...ls, { id, method: m, cents: remaining }]);
    setSel(id); buf.current = "";
  };
  const edit = (next: number) => setLines((ls) => ls.map((l) => (l.id === sel ? { ...l, cents: Math.max(0, next) } : l)));
  const key = (k: string) => {
    if (!sel) return;
    const cur = lines.find((l) => l.id === sel);
    if (!cur) return;
    if (k.startsWith("+")) { edit(cur.cents + Number(k.slice(1)) * 100); buf.current = ""; return; }
    let b = buf.current;
    if (k === "⌫") b = b.slice(0, -1);
    else if (k === ".") b = b.includes(".") ? b : (b || "0") + ".";
    else if (/^\d$/.test(k)) b = (b === "0" ? "" : b) + k;
    if (b.includes(".") && b.split(".")[1]!.length > 2) return;
    buf.current = b;
    edit(Math.round(Number(b || "0") * 100));
  };
  const remove = (id: string) => { setLines((ls) => ls.filter((l) => l.id !== id)); if (sel === id) { setSel(null); buf.current = ""; } };
  const keys = useMemo(() => ["1", "2", "3", "+10", "4", "5", "6", "+20", "7", "8", "9", "+50", ".", "0", "⌫"], []);

  return (
    <div className="payscreen" role="dialog" aria-label={t("Payment")}>
      <div className="pay-left">
        <div className="pay-methods">
          {METHODS.map((m) => (
            <button key={m.key} type="button" className="pay-method" onClick={() => add(m.key)}>
              <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICON[m.key]} /></svg>
              <span>{names[m.key]}</span>
            </button>
          ))}
        </div>
        <ul className="pay-lines" aria-label={t("Payments")}>
          {lines.map((l) => (
            <li key={l.id} className={sel === l.id ? "on" : ""}>
              <button type="button" className="pay-line-main" onClick={() => { setSel(l.id); buf.current = ""; }}>
                <span>{names[l.method]}</span><b className="num">{fmt(l.cents)}</b>
              </button>
              <button type="button" className="pay-line-x" aria-label={t("Remove")} onClick={() => remove(l.id)}>✕</button>
            </li>
          ))}
          {lines.length === 0 && <li className="pay-empty muted">{t("Choose how the customer pays. You can use more than one.")}</li>}
        </ul>
        <div className="pay-keys" role="group" aria-label={t("Amount")}>
          {keys.map((k) => <button key={k} type="button" className={k.startsWith("+") ? "quick" : k === "⌫" ? "back" : ""} disabled={!sel} onClick={() => key(k)}>{k}</button>)}
        </div>
        <div className="pay-actions">
          <button type="button" className="btn ghost" onClick={onBack}>{t("Back")}</button>
          <button type="button" className="btn lg" disabled={!ok || pending} onClick={() => onPay(lines.filter((l) => l.cents > 0), change, tip)}>{pending ? t("Working…") : t("Validate")}</button>
        </div>
      </div>
      <div className="pay-right">
        {customer && <div className="pay-customer">{customer}</div>}
        <p className="pay-label">{remaining > 0 ? t("Remaining") : change > 0 ? t("Change") : t("Paid in full")}</p>
        <p className={`pay-amount num ${remaining === 0 && !overNonCash ? "ok" : ""}`}>{fmt(remaining > 0 ? remaining : change)}</p>
        <p className="muted num pay-sub">{t("Total due {amount}", { amount: fmt(due) })}{paid > 0 ? " · " + t("paid {amount}", { amount: fmt(paid) }) : ""}</p>
        <div className="pay-tip" role="group" aria-label={t("Tip")}>
          <span className="pay-label">{t("Tip")}</span>
          <div className="pay-tip-opts">
            <button type="button" className={tip === 0 && !customTip ? "on" : ""} onClick={() => { setTip(0); setCustomTip(false); }}>{t("None")}</button>
            {[5, 10, 15].map((p) => <button key={p} type="button" className={!customTip && tip === Math.round(base * p / 100) && tip > 0 ? "on" : ""} onClick={() => { setTip(Math.round(base * p / 100)); setCustomTip(false); }}>{p}%</button>)}
            <button type="button" className={customTip ? "on" : ""} onClick={() => setCustomTip(true)}>{t("Other")}</button>
          </div>
          {customTip && <input inputMode="decimal" autoFocus aria-label={t("Tip amount")} placeholder="0.00" defaultValue={tip ? fmt(tip) : ""} onChange={(e) => setTip(Math.max(0, Math.round(Number(e.target.value.replace(/[^\d.]/g, "") || "0") * 100)))} />}
          {tip > 0 && <p className="muted num pay-sub">{t("Includes a tip of {amount}", { amount: fmt(tip) })}</p>}
        </div>
        {overNonCash && <p role="alert" className="badge bad msg">{t("Card and mobile payments can't be more than what is due. Lower it, or take the extra in cash.")}</p>}
        {error && <p role="alert" className="badge bad msg">{error}</p>}
      </div>
    </div>
  );
}
