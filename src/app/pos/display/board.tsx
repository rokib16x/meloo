"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { useT } from "@/i18n/client";

export interface DisplayState { lines: { name: string; qty: number; amount: string }[]; subtotal: string; tax: string; total: string; paid?: { number: string; change: string; receiptPath?: string } }
export const DISPLAY_CHANNEL = "meloo-till-display";

/**
 * The screen the customer faces. On the till's own browser it follows the till through a BroadcastChannel; on another device
 * (opened from the till's QR code) it asks the server for the basket every second.
 */
export interface DisplaySlide { title: string; body: string; image_url: string | null }

export function DisplayBoard({ company, token, initial = null, slides: first = [] }: { company: string; token?: string; initial?: DisplayState | null; slides?: DisplaySlide[] }) {
  const t = useT();
  const [s, setS] = useState<DisplayState | null>(initial);
  const [lost, setLost] = useState(false);
  const [slides, setSlides] = useState(first);
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (token) return;
    const ch = new BroadcastChannel(DISPLAY_CHANNEL);
    ch.onmessage = (e) => setS(e.data as DisplayState);
    ch.postMessage({ hello: true });
    return () => ch.close();
  }, [token]);
  useEffect(() => {
    if (!token) return;
    let stop = false;
    const tick = async () => {
      try {
        const r = await fetch(`/api/pos-display/${token}`, { cache: "no-store" });
        if (stop) return;
        if (r.status === 404) { setLost(true); return; }
        if (r.ok) { setLost(false); const j = (await r.json()) as { state: DisplayState | null; slides?: DisplaySlide[] }; setS(j.state); if (j.slides) setSlides(j.slides); }
      } catch { /* offline: keep showing the last basket */ }
    };
    const id = setInterval(tick, 1000);
    return () => { stop = true; clearInterval(id); };
  }, [token]);
  const [receiptQr, setReceiptQr] = useState<string | null>(null);
  const receiptPath = s?.paid?.receiptPath;
  useEffect(() => {
    if (!receiptPath) { setReceiptQr(null); return; }
    let live = true;
    QRCode.toDataURL(location.origin + receiptPath, { margin: 1, width: 220 }).then((u) => { if (live) setReceiptQr(u); }).catch(() => undefined);
    return () => { live = false; };
  }, [receiptPath]);
  // While idle the screen cycles the welcome and the shop's slides.
  useEffect(() => {
    if (slides.length === 0) return;
    const id = setInterval(() => setFrame((f) => f + 1), 6000);
    return () => clearInterval(id);
  }, [slides.length]);
  const slide = slides.length > 0 && frame % (slides.length + 1) > 0 ? slides[(frame % (slides.length + 1)) - 1] : null;
  const busy = !!s && !s.paid && s.lines.length > 0;
  return (
    <main className="cdisplay">
      <aside className="cdisplay-brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/meloo-lockup-white.svg" alt="Meloo" />
        <p>{company}</p>
      </aside>
      <section className="cdisplay-main">
        {lost ? (
          <p className="cdisplay-welcome">{t("This screen is closed.")}</p>
        ) : s?.paid ? (
          <div className="cdisplay-welcome"><span>{t("Thank you!")}</span><small>{s.paid.number}{Number(s.paid.change) > 0 ? " · " + t("your change: {amount}", { amount: s.paid.change }) : ""}</small>
            {receiptQr && (
              <div className="cdisplay-qr">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={receiptQr} alt={t("QR code for your receipt")} width={160} height={160} />
                <small>{t("Scan for your receipt")}</small>
              </div>
            )}
          </div>
        ) : busy ? (
          <>
            <ul className="cdisplay-lines">{s.lines.map((l, i) => <li key={i}><span>{l.qty} × {l.name}</span><span className="num">{l.amount}</span></li>)}</ul>
            <dl className="cdisplay-totals num"><div><dt>{t("Subtotal")}</dt><dd>{s.subtotal}</dd></div><div><dt>{t("VAT")}</dt><dd>{s.tax}</dd></div><div className="big"><dt>{t("Total")}</dt><dd>{s.total}</dd></div></dl>
          </>
        ) : (
          slide ? (
            <div className="cdisplay-welcome cdisplay-slide">
              {slide.image_url && /* eslint-disable-next-line @next/next/no-img-element */ <img src={slide.image_url} alt="" />}
              <span>{slide.title}</span>{slide.body && <small>{slide.body}</small>}
            </div>
          ) : <p className="cdisplay-welcome">{t("Welcome")}</p>
        )}
      </section>
    </main>
  );
}
