"use client";

import { useMemo, useState, useTransition } from "react";
import { checkoutAction } from "../../actions";

export interface TillProduct {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  price: string;
  kind: "goods" | "service";
}

// Money on this screen is a visual aid in whole cents; the server recomputes every total in the database.
const cents = (v: string) => Math.round(Number(v) * 100);
const fmt = (c: number) => (c / 100).toFixed(2);

type Method = "cash" | "card" | "mobile";

export function Terminal({ sessionId, taxRate, products, canDiscount }: { sessionId: string; taxRate: string; products: TillProduct[]; canDiscount: boolean }) {
  const [q, setQ] = useState("");
  const [cart, setCart] = useState<{ p: TillProduct; qty: number; disc: number }[]>([]);
  const [method, setMethod] = useState<Method>("cash");
  const [tendered, setTendered] = useState("");
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<{ number: string; total: string; change: string; orderId: string } | null>(null);
  const [pending, start] = useTransition();

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (n ? products.filter((p) => p.name.toLowerCase().includes(n) || p.sku.toLowerCase().includes(n) || p.barcode === n) : products).slice(0, 60);
  }, [q, products]);

  const rate = Number(taxRate);
  const sub = cart.reduce((n, l) => n + Math.round(l.qty * cents(l.p.price) * (1 - l.disc / 100)), 0);
  const tax = cart.reduce((n, l) => n + Math.round(Math.round(l.qty * cents(l.p.price) * (1 - l.disc / 100)) * rate / 100), 0);
  const total = sub + tax;
  const paid = method === "cash" ? (tendered === "" ? total : cents(tendered)) : total;
  const change = Math.max(0, paid - total);

  const add = (p: TillProduct) => { setReceipt(null); setCart((c) => { const i = c.findIndex((x) => x.p.id === p.id && x.disc === 0); return i >= 0 ? c.map((x, k) => (k === i ? { ...x, qty: x.qty + 1 } : x)) : [...c, { p, qty: 1, disc: 0 }]; }); };
  const bump = (i: number, d: number) => setCart((c) => c.map((x, k) => (k === i ? { ...x, qty: x.qty + d } : x)).filter((x) => x.qty > 0));
  const scan = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    const hit = products.find((p) => p.barcode === q.trim()) ?? (shown.length === 1 ? shown[0] : undefined);
    if (hit) { add(hit); setQ(""); }
  };

  const charge = () => {
    setError("");
    start(async () => {
      const res = await checkoutAction({
        sessionId,
        lines: cart.map((l) => ({ productId: l.p.id, qty: String(l.qty), discountPct: String(l.disc) })),
        payments: [{ method, amount: fmt(method === "cash" ? Math.max(paid, total) : total) }],
      });
      if (res.ok) { setReceipt(res); setCart([]); setTendered(""); setMethod("cash"); } else setError(res.message);
    });
  };

  return (
    <div className="till">
      <section className="till-products" aria-label="Products">
        <input className="till-search" type="search" placeholder="Search, or scan a barcode and press Enter" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={scan} autoFocus />
        <div className="till-grid">
          {shown.map((p) => (
            <button key={p.id} type="button" className="till-item" onClick={() => add(p)}>
              <span className="till-item-name">{p.name}</span>
              <span className="till-item-price num">{p.price}</span>
            </button>
          ))}
          {shown.length === 0 && <p className="muted">Nothing matches.</p>}
        </div>
      </section>

      <aside className="till-cart" aria-label="Sale">
        {receipt && (
          <div className="till-receipt" role="status">
            <strong>{receipt.number} paid</strong>
            <span className="num">Total {receipt.total}{Number(receipt.change) > 0 ? ` · change ${receipt.change}` : ""}</span>
            <a href={`/pos/orders/${receipt.orderId}`}>View receipt</a>
          </div>
        )}
        <ul className="till-lines">
          {cart.map((l, i) => (
            <li key={l.p.id + i}>
              <div className="till-line-name">{l.p.name}<span className="muted num"> {l.p.price}{l.disc > 0 ? ` −${l.disc}%` : ""}</span></div>
              <div className="till-qty">
                <button type="button" aria-label="Less" onClick={() => bump(i, -1)}>−</button>
                <span className="num">{l.qty}</span>
                <button type="button" aria-label="More" onClick={() => bump(i, 1)}>+</button>
              </div>
              <div className="num till-line-total">{fmt(Math.round(l.qty * cents(l.p.price) * (1 - l.disc / 100)))}</div>
              {canDiscount && <input className="till-disc" aria-label="Discount %" inputMode="decimal" placeholder="%" value={l.disc || ""} onChange={(e) => setCart((c) => c.map((x, k) => (k === i ? { ...x, disc: Math.min(100, Math.max(0, Number(e.target.value) || 0)) } : x)))} />}
            </li>
          ))}
          {cart.length === 0 && <li className="muted">Tap a product to start a sale.</li>}
        </ul>
        <dl className="till-totals num">
          <div><dt>Subtotal</dt><dd>{fmt(sub)}</dd></div>
          <div><dt>VAT {taxRate}%</dt><dd>{fmt(tax)}</dd></div>
          <div className="big"><dt>Total</dt><dd>{fmt(total)}</dd></div>
        </dl>
        <div className="till-methods" role="radiogroup" aria-label="Payment method">
          {(["cash", "card", "mobile"] as Method[]).map((m) => <button key={m} type="button" role="radio" aria-checked={method === m} className={method === m ? "on" : ""} onClick={() => setMethod(m)}>{m[0]!.toUpperCase() + m.slice(1)}</button>)}
        </div>
        {method === "cash" && cart.length > 0 && (
          <label className="till-tender">Cash received<input inputMode="decimal" placeholder={fmt(total)} value={tendered} onChange={(e) => setTendered(e.target.value)} /></label>
        )}
        {method === "cash" && change > 0 && <p className="till-change num">Change {fmt(change)}</p>}
        {error && <p role="alert" className="badge bad msg">{error}</p>}
        <button className="btn lg till-charge" type="button" disabled={pending || cart.length === 0 || paid < total} onClick={charge}>{pending ? "Charging…" : `Charge ${fmt(total)}`}</button>
      </aside>
    </div>
  );
}
