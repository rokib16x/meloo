"use client";

import { useEffect, useState } from "react";

export interface DisplayState { lines: { name: string; qty: number; amount: string }[]; subtotal: string; tax: string; total: string; paid?: { number: string; change: string } }
export const DISPLAY_CHANNEL = "meloo-till-display";

export function DisplayBoard({ company }: { company: string }) {
  const [s, setS] = useState<DisplayState | null>(null);
  useEffect(() => {
    const ch = new BroadcastChannel(DISPLAY_CHANNEL);
    ch.onmessage = (e) => setS(e.data as DisplayState);
    ch.postMessage({ hello: true });
    return () => ch.close();
  }, []);
  return (
    <main className="display">
      <h1>{company}</h1>
      {s?.paid ? (
        <div className="thanks"><p>Thank you!</p><p className="muted">{s.paid.number}{Number(s.paid.change) > 0 ? ` · your change: ${s.paid.change}` : ""}</p></div>
      ) : s && s.lines.length > 0 ? (
        <>
          <ul>{s.lines.map((l, i) => <li key={i}><span>{l.qty} × {l.name}</span><span className="num">{l.amount}</span></li>)}</ul>
          <dl className="num"><div><dt>Subtotal</dt><dd>{s.subtotal}</dd></div><div><dt>VAT</dt><dd>{s.tax}</dd></div><div className="big"><dt>Total</dt><dd>{s.total}</dd></div></dl>
        </>
      ) : (
        <p className="muted">Welcome.</p>
      )}
    </main>
  );
}
