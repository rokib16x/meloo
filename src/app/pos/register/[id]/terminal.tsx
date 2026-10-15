"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { batchesAction, checkoutAction, lookupAction, quoteAction, rxLinesAction } from "../../actions";

export interface TillProduct {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  price: string;
  kind: "goods" | "service";
  tracking: "none" | "lot" | "lot_expiry";
  schedule: "otc" | "rx" | "controlled";
}

// Money on this screen is a visual aid in whole cents; the server recomputes every total in the database.
const cents = (v: string) => Math.round(Number(v) * 100);
const fmt = (c: number) => (c / 100).toFixed(2);
const clean = (v: string) => String(Number(v));

type Method = "cash" | "card" | "mobile";
interface Line { key: string; p: TillProduct; qty: number; disc: number; extra: Record<string, string>; note: string }
type Batch = Awaited<ReturnType<typeof batchesAction>>[number];
type RxLine = Awaited<ReturnType<typeof rxLinesAction>>[number];

export function Terminal({ sessionId, outletId, taxRate, products, customers, canDiscount }: {
  sessionId: string; outletId: string; taxRate: string; products: TillProduct[]; customers: { id: string; name: string }[]; canDiscount: boolean;
}) {
  const [q, setQ] = useState("");
  const [cart, setCart] = useState<Line[]>([]);
  const [customer, setCustomer] = useState("");
  const [method, setMethod] = useState<Method>("cash");
  const [tendered, setTendered] = useState("");
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<{ number: string; total: string; change: string; orderId: string } | null>(null);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [pick, setPick] = useState<{ p: TillProduct; qty: number; batches: Batch[]; rx: RxLine[] } | null>(null);
  const [chosenLot, setChosenLot] = useState("");
  const [chosenRx, setChosenRx] = useState("");
  const [pending, start] = useTransition();
  const search = useRef<HTMLInputElement>(null);

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (n ? products.filter((p) => p.name.toLowerCase().includes(n) || p.sku.toLowerCase().includes(n) || p.barcode === n) : products).slice(0, 60);
  }, [q, products]);

  // Ask the server what each line costs (price lists, quantity breaks) whenever the basket or the customer changes.
  const basketKey = JSON.stringify(cart.map((l) => [l.p.id, l.qty])) + customer;
  useEffect(() => {
    if (cart.length === 0) { setPrices({}); return; }
    let live = true;
    const t = setTimeout(async () => {
      const res = await quoteAction({ outletId, customerId: customer || undefined, lines: cart.map((l) => ({ productId: l.p.id, qty: String(l.qty) })) });
      if (live && res) setPrices(Object.fromEntries(cart.map((l, i) => [l.key, res[i]!])));
    }, 150);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basketKey]);

  const unit = (l: Line) => prices[l.key] ?? l.p.price;
  const lineCents = (l: Line) => Math.round(l.qty * cents(unit(l)) * (1 - l.disc / 100));
  const rate = Number(taxRate);
  const sub = cart.reduce((n, l) => n + lineCents(l), 0);
  const tax = cart.reduce((n, l) => n + Math.round((lineCents(l) * rate) / 100), 0);
  const total = sub + tax;
  const paid = method === "cash" ? (tendered === "" ? total : cents(tendered)) : total;
  const change = Math.max(0, paid - total);

  const push = (p: TillProduct, qty: number, extra: Record<string, string> = {}, note = "") => {
    setReceipt(null);
    setCart((c) => {
      const same = (x: Line) => x.p.id === p.id && x.disc === 0 && JSON.stringify(x.extra) === JSON.stringify(extra);
      const i = c.findIndex(same);
      return i >= 0 ? c.map((x, k) => (k === i ? { ...x, qty: x.qty + qty } : x)) : [...c, { key: crypto.randomUUID(), p, qty, disc: 0, extra, note }];
    });
  };

  // Tapping a product: plain items go straight in. Batch-tracked goods and prescription medicine ask first.
  const add = (p: TillProduct, qty = 1) => {
    setError("");
    if (p.tracking === "none" && p.schedule === "otc") return push(p, qty);
    start(async () => {
      const [batches, rx] = await Promise.all([p.tracking !== "none" ? batchesAction(outletId, p.id) : Promise.resolve([]), p.schedule !== "otc" && customer ? rxLinesAction(customer, p.id) : Promise.resolve([])]);
      if (p.schedule !== "otc" && !customer) { setError(`${p.name} needs a prescription: choose the patient as the customer first.`); return; }
      setChosenLot(""); setChosenRx(rx[0]?.id ?? "");
      setPick({ p, qty, batches, rx });
    });
  };
  const confirmPick = () => {
    if (!pick) return;
    const extra: Record<string, string> = {};
    let note = "";
    if (chosenLot) { extra.lotId = chosenLot; note = "batch " + (pick.batches.find((b) => b.lotId === chosenLot)?.code ?? ""); }
    if (pick.p.schedule !== "otc") {
      if (!chosenRx) { setError("Choose the prescription line."); return; }
      extra.rxLineId = chosenRx;
      note = [note, "Rx " + (pick.rx.find((r) => r.id === chosenRx)?.number ?? "")].filter(Boolean).join(" · ");
    }
    push(pick.p, pick.qty, extra, note);
    setPick(null);
  };

  const bump = (key: string, d: number) => setCart((c) => c.map((x) => (x.key === key ? { ...x, qty: x.qty + d } : x)).filter((x) => x.qty > 0));
  const scan = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    const code = q.trim();
    if (!code) return;
    start(async () => {
      const hit = await lookupAction(code);
      const p = hit ? products.find((x) => x.id === hit.productId) : shown.length === 1 ? shown[0] : undefined;
      if (!p) { setError(`No product for “${code}”.`); return; }
      setError("");
      add(p, hit ? Number(hit.qty) : 1);
      setQ("");
      search.current?.focus();
    });
  };

  const charge = () => {
    setError("");
    start(async () => {
      const res = await checkoutAction({
        sessionId,
        customerId: customer || undefined,
        lines: cart.map((l) => ({ productId: l.p.id, qty: String(l.qty), discountPct: String(l.disc), extra: l.extra })),
        payments: [{ method, amount: fmt(method === "cash" ? Math.max(paid, total) : total) }],
      });
      if (res.ok) { setReceipt(res); setCart([]); setTendered(""); setMethod("cash"); } else setError(res.message);
    });
  };

  return (
    <div className="till">
      <section className="till-products" aria-label="Products">
        <input ref={search} className="till-search" type="search" placeholder="Search, or scan a barcode and press Enter" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={scan} autoFocus />
        <div className="till-grid">
          {shown.map((p) => (
            <button key={p.id} type="button" className="till-item" onClick={() => add(p)}>
              <span className="till-item-name">{p.name}{p.schedule !== "otc" && <span className="badge warn" style={{ marginLeft: 6 }}>{p.schedule === "rx" ? "Rx" : "Controlled"}</span>}</span>
              <span className="till-item-price num">{clean(p.price)}{p.tracking !== "none" ? " · batches" : ""}</span>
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
        {customers.length > 0 && (
          <label className="till-tender">Customer
            <select value={customer} onChange={(e) => setCustomer(e.target.value)}><option value="">Walk-in</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          </label>
        )}
        <ul className="till-lines">
          {cart.map((l) => (
            <li key={l.key}>
              <div className="till-line-name">{l.p.name}<span className="muted num"> {clean(unit(l))}{l.disc > 0 ? ` −${l.disc}%` : ""}{unit(l) !== l.p.price ? " · list price" : ""}</span>{l.note && <div className="muted">{l.note}</div>}</div>
              <div className="till-qty">
                <button type="button" aria-label="Less" onClick={() => bump(l.key, -1)}>−</button>
                <span className="num">{l.qty}</span>
                <button type="button" aria-label="More" onClick={() => bump(l.key, 1)}>+</button>
              </div>
              <div className="num till-line-total">{fmt(lineCents(l))}</div>
              {canDiscount && <input className="till-disc" aria-label="Discount %" inputMode="decimal" placeholder="%" value={l.disc || ""} onChange={(e) => setCart((c) => c.map((x) => (x.key === l.key ? { ...x, disc: Math.min(100, Math.max(0, Number(e.target.value) || 0)) } : x)))} />}
            </li>
          ))}
          {cart.length === 0 && <li className="muted">Tap a product or scan to start a sale.</li>}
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
        <button className="btn lg till-charge" type="button" disabled={pending || cart.length === 0 || paid < total} onClick={charge}>{pending ? "Working…" : `Charge ${fmt(total)}`}</button>
      </aside>

      {pick && (
        <div className="sheet-scrim" role="presentation" onClick={() => setPick(null)}>
          <div className="sheet" role="dialog" aria-label={pick.p.name} onClick={(e) => e.stopPropagation()}>
            <h2>{pick.p.name}</h2>
            {pick.p.tracking !== "none" && (
              <fieldset>
                <legend>Batch</legend>
                <div className="chips">
                  <button type="button" className={`chip-btn ${chosenLot === "" ? "on" : ""}`} aria-pressed={chosenLot === ""} onClick={() => setChosenLot("")}>Automatic · earliest expiry</button>
                  {pick.batches.map((b) => (
                    <button key={b.lotId ?? "none"} type="button" disabled={b.expired} className={`chip-btn ${chosenLot === b.lotId ? "on" : ""} ${b.expired ? "expired" : ""}`} aria-pressed={chosenLot === b.lotId} onClick={() => setChosenLot(b.lotId ?? "")}>
                      {b.code ?? "no batch"} · {clean(b.qty)} left{b.expiry ? ` · ${b.expired ? "EXPIRED" : b.daysLeft! <= 30 ? `${b.daysLeft} days left` : b.expiry}` : ""}
                    </button>
                  ))}
                </div>
                {pick.batches.some((b) => !b.expired && b.daysLeft !== null && b.daysLeft <= 30) && <p className="muted">Batches close to expiry are marked. The automatic choice sells them first.</p>}
              </fieldset>
            )}
            {pick.p.schedule !== "otc" && (
              <fieldset>
                <legend>Prescription ({pick.p.schedule === "rx" ? "prescription medicine" : "controlled medicine"})</legend>
                {pick.rx.length === 0 ? <p className="badge bad msg">This patient has no open prescription for {pick.p.name}.</p> : (
                  <div className="chips">
                    {pick.rx.map((r) => <button key={r.id} type="button" className={`chip-btn ${chosenRx === r.id ? "on" : ""}`} aria-pressed={chosenRx === r.id} onClick={() => setChosenRx(r.id)}>{r.number} · {r.remaining} left · until {r.validUntil}</button>)}
                  </div>
                )}
              </fieldset>
            )}
            {error && <p role="alert" className="badge bad msg">{error}</p>}
            <div className="actions"><button className="btn" type="button" disabled={pick.p.schedule !== "otc" && pick.rx.length === 0} onClick={confirmPick}>Add to sale</button><button className="btn ghost" type="button" onClick={() => setPick(null)}>Cancel</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
