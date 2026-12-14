"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { useT } from "@/i18n/client";
import { Modal } from "../../../ui/kit/dialogs";
import { THEME_KEY } from "../../../ui/appearance";
import { cashMoveAction, displayLinkAction } from "../../actions";

interface InstallPrompt extends Event { prompt: () => Promise<void> }

/** The till's options: customer screen, dark mode, install, cash in/out, reload, and the ways out. Plus whether the till is online. */
export function TillMenu({ sessionId, online, waiting, onLinked }: { sessionId: string; online: boolean; waiting: number; onLinked: () => void }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [dlg, setDlg] = useState<null | "display" | "cash">(null);
  const [dark, setDark] = useState(false);
  const install = useRef<InstallPrompt | null>(null);
  const [canInstall, setCanInstall] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDark(document.documentElement.dataset.theme === "dark");
    const on = (e: Event) => { e.preventDefault(); install.current = e as InstallPrompt; setCanInstall(true); };
    window.addEventListener("beforeinstallprompt", on);
    return () => window.removeEventListener("beforeinstallprompt", on);
  }, []);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  const toggleDark = () => {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem(THEME_KEY, next); } catch { /* private mode: the choice just lasts until reload */ }
    setDark(!dark);
    setOpen(false);
  };
  const choose = (d: "display" | "cash") => { setOpen(false); setDlg(d); };

  return (
    <div className="till-menu" ref={box}>
      <span className={`badge ${online ? (waiting ? "warn" : "ok") : "bad"}`} title={online ? t("Connected") : t("Offline: sales are kept on this device")}>
        {online ? (waiting ? t("{n} waiting", { n: waiting }) : t("Online")) : t("Offline")}
      </span>
      <button type="button" className="icon-btn" aria-haspopup="menu" aria-expanded={open} aria-label={t("Till options")} onClick={() => setOpen((v) => !v)}>⋮</button>
      {open && (
        <div className="dropdown" role="menu">
          <button type="button" role="menuitem" onClick={() => choose("display")}>{t("Customer display")}</button>
          <button type="button" role="menuitem" onClick={toggleDark}>{dark ? t("Switch to light mode") : t("Switch to dark mode")}</button>
          {canInstall && <button type="button" role="menuitem" onClick={() => { void install.current?.prompt(); setOpen(false); }}>{t("Install app")}</button>}
          <button type="button" role="menuitem" onClick={() => choose("cash")}>{t("Cash in / out")}</button>
          <button type="button" role="menuitem" onClick={() => { setOpen(false); router.refresh(); }}>{t("Reload data")}</button>
          <hr />
          <Link role="menuitem" href="/catalog/products/new">{t("Create product")}</Link>
          <Link role="menuitem" href="/pos">{t("Backend")}</Link>
          <Link role="menuitem" href={`/pos/shifts/${sessionId}`}>{t("Close register")}</Link>
        </div>
      )}
      {dlg === "display" && <DisplayDialog sessionId={sessionId} onLinked={onLinked} onClose={() => setDlg(null)} />}
      {dlg === "cash" && <CashDialog sessionId={sessionId} onClose={() => setDlg(null)} />}
    </div>
  );
}

function DisplayDialog({ sessionId, onLinked, onClose }: { sessionId: string; onLinked: () => void; onClose: () => void }) {
  const t = useT();
  const [qr, setQr] = useState<{ url: string; img: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const here = () => { window.open("/pos/display", "meloo-customer-display", "popup,width=1100,height=700"); onClose(); };
  const other = async () => {
    setBusy(true); setError("");
    const r = await displayLinkAction(sessionId);
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    const url = location.origin + r.path;
    setQr({ url, img: await QRCode.toDataURL(url, { margin: 1, width: 280 }) });
    onLinked();
  };
  const copy = async () => { try { await navigator.clipboard.writeText(qr!.url); setCopied(true); } catch { /* clipboard blocked: the link is shown to copy by hand */ } };

  return (
    <Modal title={t("Open customer display")} onClose={onClose}>
      {qr ? (
        <div className="display-qr">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr.img} alt={t("QR code for the customer display")} width={280} height={280} />
          <p className="muted">{t("Scan this with the device the customer will see. It follows this till until the shift is closed.")}</p>
          <input readOnly value={qr.url} aria-label={t("Link")} onFocus={(e) => e.currentTarget.select()} />
          <button type="button" className="btn ghost" onClick={() => void copy()}>{copied ? t("Copied") : t("Copy link")}</button>
        </div>
      ) : (
        <div className="display-choices">
          <p className="muted">{t("Show the customer their basket and total on a second screen.")}</p>
          <button type="button" className="btn" onClick={here}>{t("This device")}</button>
          <button type="button" className="btn ghost" disabled={busy} onClick={() => void other()}>{t("Display QR")}</button>
          {error && <p className="badge bad msg" role="alert">{error}</p>}
        </div>
      )}
    </Modal>
  );
}

function CashDialog({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const t = useT();
  const [kind, setKind] = useState<"in" | "out">("in");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await cashMoveAction(sessionId, kind, amount, reason);
    setBusy(false);
    if (r?.ok) { setAmount(""); setReason(""); }
    setMsg(r ? { ok: r.ok, text: r.message } : null);
  };
  return (
    <Modal title={t("Cash in / out")} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <div className="till-cats" role="radiogroup" aria-label={t("Direction")}>
          <button type="button" role="radio" aria-checked={kind === "in"} className={kind === "in" ? "on" : ""} onClick={() => setKind("in")}>{t("Cash in")}</button>
          <button type="button" role="radio" aria-checked={kind === "out"} className={kind === "out" ? "on" : ""} onClick={() => setKind("out")}>{t("Cash out")}</button>
        </div>
        <label>{t("Amount")}<input inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" autoFocus /></label>
        <label>{t("Reason")}<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("Bank drop, petty cash, float top-up…")} maxLength={200} /></label>
        {msg && <p className={`badge ${msg.ok ? "ok" : "bad"} msg`} role="status">{msg.text}</p>}
        <div className="modal-actions"><button className="btn" disabled={busy}>{kind === "in" ? t("Add cash") : t("Take cash out")}</button><button type="button" className="btn ghost" onClick={onClose}>{t("Close")}</button></div>
      </form>
    </Modal>
  );
}
