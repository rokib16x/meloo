"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useT } from "@/i18n/client";
import { Modal } from "../../../ui/kit/dialogs";
import { DISPLAY_CHANNEL, type DisplayState } from "../../display/board";
import { enqueue, flag, loadQueue, remove, type QueuedSale } from "./offline";
import { LineOptions } from "./line-options";
import { CustomerBox, type Member } from "./customer-box";
import { TillMenu } from "./till-menu";
import { PayScreen, type PayLine } from "./pay-screen";
import { batchesAction, checkoutAction, giftBalanceAction, pushDisplayAction, receiptLinkAction, loyaltyAction, lookupAction, quoteAction, rxLinesAction } from "../../actions";

export interface TillProduct {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  price: string;
  kind: "goods" | "service";
  tracking: "none" | "lot" | "lot_expiry" | "serial";
  schedule: "otc" | "rx" | "controlled";
}

// Money on this screen is a visual aid in whole cents; the server recomputes every total in the database.
const cents = (v: string) => Math.round(Number(v) * 100);
const fmt = (c: number) => (c / 100).toFixed(2);
const clean = (v: string) => String(Number(v));

interface Line { key: string; p: TillProduct; qty: number; disc: number; extra: Record<string, string>; note: string; price?: string; memo?: string }
type Batch = Awaited<ReturnType<typeof batchesAction>>[number];
type RxLine = Awaited<ReturnType<typeof rxLinesAction>>[number];

export function Terminal({ sessionId, outletId, taxRate, products, canDiscount, vouchers = false }: {
  sessionId: string; outletId: string; taxRate: string; products: TillProduct[]; canDiscount: boolean;
  /** Gift cards and loyalty points can be taken as payment (the retail pack is on). */
  vouchers?: boolean;
}) {
  const t = useT();
  const [q, setQ] = useState("");
  const [cart, setCart] = useState<Line[]>([]);
  const [member, setMember] = useState<Member | null>(null);
  const customer = member?.id ?? "";
  const [askMember, setAskMember] = useState<TillProduct | null>(null);
  const [paying, setPaying] = useState(false);
  const [linked, setLinked] = useState(false);
  const [coupon, setCoupon] = useState("");
  const [giftCode, setGiftCode] = useState("");
  const [giftAmount, setGiftAmount] = useState("");
  const [giftLeft, setGiftLeft] = useState<string | null | undefined>(undefined);
  const [pointsAmount, setPointsAmount] = useState("");
  const [loyalty, setLoyalty] = useState<{ enabled: boolean; points: number; pointValue: string } | null>(null);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<{ number: string; total: string; change: string; orderId: string; offline?: boolean } | null>(null);
  const [queue, setQueue] = useState<QueuedSale[]>([]);
  const [online, setOnline] = useState(true);
  const [keepMsg, setKeepMsg] = useState("");
  const [canKeep, setCanKeep] = useState(false);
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
  const basketKey = JSON.stringify(cart.map((l) => [l.p.id, l.qty])) + customer + coupon.trim().toUpperCase();
  useEffect(() => {
    if (cart.length === 0) { setPrices({}); return; }
    let live = true;
    const timer = setTimeout(async () => {
      const res = await quoteAction({ outletId, customerId: customer || undefined, coupons: coupon.trim() ? [coupon.trim()] : undefined, lines: cart.map((l) => ({ productId: l.p.id, qty: String(l.qty) })) }).catch(() => null);
      if (live && res) setPrices(Object.fromEntries(cart.map((l, i) => [l.key, res[i]!])));
    }, 150);
    return () => { live = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basketKey]);

  const unit = (l: Line) => l.price ?? prices[l.key] ?? l.p.price;
  const [editKey, setEditKey] = useState<string | null>(null);
  const lineCents = (l: Line) => Math.round(l.qty * cents(unit(l)) * (1 - l.disc / 100));
  const rate = Number(taxRate);
  const sub = cart.reduce((n, l) => n + lineCents(l), 0);
  const tax = cart.reduce((n, l) => n + Math.round((lineCents(l) * rate) / 100), 0);
  const total = sub + tax;
  // Gift card and points pay part of the bill first; the chosen method pays what is left.
  const voucher = Math.min(total, cents(giftAmount || "0") + cents(pointsAmount || "0"));
  const due = Math.max(0, total - voucher);
  useEffect(() => {
    if (!vouchers || !customer) { setLoyalty(null); setPointsAmount(""); return; }
    let live = true;
    loyaltyAction(customer).then((r) => { if (live) setLoyalty(r); });
    return () => { live = false; };
  }, [customer, vouchers]);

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
      if (p.schedule !== "otc" && !customer) { setAskMember(p); return; }
      setChosenLot(""); setChosenRx(rx[0]?.id ?? "");
      setPick({ p, qty, batches, rx });
    });
  };
  const confirmPick = () => {
    if (!pick) return;
    const extra: Record<string, string> = {};
    let note = "";
    if (chosenLot) { extra.lotId = chosenLot; note = t("batch {code}", { code: pick.batches.find((b) => b.lotId === chosenLot)?.code ?? "" }); }
    if (pick.p.schedule !== "otc") {
      if (!chosenRx) { setError(t("Choose the prescription line.")); return; }
      extra.rxLineId = chosenRx;
      note = [note, t("Rx {number}", { number: pick.rx.find((r) => r.id === chosenRx)?.number ?? "" })].filter(Boolean).join(" · ");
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
      const hit = await lookupAction(code).catch(() => null);
      const p = hit ? products.find((x) => x.id === hit.productId) : shown.length === 1 ? shown[0] : undefined;
      if (!p) { setError(t("No product for “{code}”.", { code })); return; }
      setError("");
      add(p, hit ? Number(hit.qty) : 1);
      setQ("");
      search.current?.focus();
    });
  };

  const sync = async () => {
    for (const sale of loadQueue()) {
      if (sale.error) continue;
      let res: Awaited<ReturnType<typeof checkoutAction>>;
      try {
        res = await checkoutAction(sale.input);
      } catch {
        break; // still no connection: try again later
      }
      setQueue(res.ok ? remove(sale.clientId) : flag(sale.clientId, res.message));
    }
  };
  useEffect(() => {
    setQueue(loadQueue());
    setOnline(navigator.onLine);
    setCanKeep("serviceWorker" in navigator && process.env.NODE_ENV === "production");
    const up = () => { setOnline(true); void sync(); };
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    const timer = setInterval(() => { if (loadQueue().some((x) => !x.error)) void sync(); }, 30000);
    void sync();
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const charge = (pay: PayLine[], change: number, tip = 0) => {
    setError("");
    const input = {
      clientId: crypto.randomUUID(),
      coupons: coupon.trim() ? [coupon.trim()] : [],
      sessionId,
      customerId: customer || undefined,
      tip: fmt(tip),
      lines: cart.map((l) => ({ productId: l.p.id, qty: String(l.qty), discountPct: String(l.disc), extra: l.extra, ...(l.price ? { unitPrice: l.price } : {}), ...(l.memo ? { description: l.memo } : {}) })),
      payments: [
        ...(cents(giftAmount || "0") > 0 ? [{ method: "gift_card" as const, amount: giftAmount, reference: giftCode }] : []),
        ...(cents(pointsAmount || "0") > 0 ? [{ method: "loyalty" as const, amount: pointsAmount }] : []),
        ...pay.map((l) => ({ method: l.method, amount: fmt(l.cents) })),
      ],
    };
    const done = () => { setCart([]); setMember(null); setPaying(false); setGiftCode(""); setGiftAmount(""); setGiftLeft(undefined); setPointsAmount(""); setCoupon(""); };
    start(async () => {
      let res: Awaited<ReturnType<typeof checkoutAction>>;
      try {
        res = await checkoutAction(input);
      } catch {
        // No connection (or the reply was lost): keep the sale on this device and send it when we can. Sending it twice is harmless.
        if (giftCode || cents(pointsAmount || "0") > 0) { setError(t("Gift cards and points need a connection. Take another payment, or wait until it is back.")); return; }
        const n = loadQueue().length + 1;
        setQueue(enqueue({ clientId: input.clientId, at: new Date().toISOString(), label: t("Offline sale {n}", { n }), total: fmt(total), input }));
        setReceipt({ number: t("Offline sale {n}", { n }), total: fmt(total), change: fmt(change), orderId: "", offline: true });
        done();
        return;
      }
      if (res.ok) { setReceipt(res); done(); } else setError(res.message);
    });
  };

  // The customer's screen (a second window) follows the basket.
  const channel = useRef<BroadcastChannel | null>(null);
  const shownState = useRef<DisplayState | null>(null);
  const [receiptPath, setReceiptPath] = useState<string | null>(null);
  useEffect(() => {
    setReceiptPath(null);
    if (!receipt || receipt.offline) return;
    let live = true;
    void receiptLinkAction(receipt.orderId).then((p) => { if (live) setReceiptPath(p); });
    return () => { live = false; };
  }, [receipt]);
  useEffect(() => {
    const ch = new BroadcastChannel(DISPLAY_CHANNEL);
    channel.current = ch;
    ch.onmessage = (e) => { if ((e.data as { hello?: boolean }).hello && shownState.current) ch.postMessage(shownState.current); };
    return () => { ch.close(); channel.current = null; };
  }, []);
  useEffect(() => {
    const state: DisplayState = receipt && cart.length === 0 && !receipt.offline
      ? { lines: [], subtotal: "0.00", tax: "0.00", total: receipt.total, paid: { number: receipt.number, change: receipt.change, ...(receiptPath ? { receiptPath } : {}) } }
      : { lines: cart.map((l) => ({ name: l.p.name, qty: l.qty, amount: fmt(lineCents(l)) })), subtotal: fmt(sub), tax: fmt(tax), total: fmt(total) };
    shownState.current = state;
    channel.current?.postMessage(state);
    // A screen on another device follows through the server, a moment behind.
    if (!linked) return;
    const timer = setTimeout(() => void pushDisplayAction(sessionId, state), 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart, prices, receipt, linked, receiptPath]);

  const keepOffline = async () => {
    const reg = await navigator.serviceWorker?.ready;
    if (!reg?.active) { setKeepMsg(t("Offline use isn't available in this browser.")); return; }
    reg.active.postMessage({ type: "keep-till", url: location.pathname });
    setKeepMsg(t("Done. This till will open without a connection on this device. Sign out on shared devices: that clears it."));
  };

  return (
    <div className="till">
      <section className="till-products" aria-label={t("Products")}>
        <input ref={search} className="till-search" type="search" placeholder={t("Search, or scan a barcode and press Enter")} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={scan} autoFocus />
        <div className="till-grid">
          {shown.map((p) => (
            <button key={p.id} type="button" className="till-item" onClick={() => add(p)}>
              <span className="till-item-name">{p.name}{p.schedule !== "otc" && <span className="badge warn" style={{ marginLeft: 6 }}>{p.schedule === "rx" ? t("Rx") : t("Controlled")}</span>}</span>
              <span className="till-item-price num">{clean(p.price)}{p.tracking !== "none" ? " · " + t("batches") : ""}</span>
            </button>
          ))}
          {shown.length === 0 && <p className="muted">{t("Nothing matches.")}</p>}
        </div>
      </section>

      <aside className="till-cart" aria-label={t("Sale")}>
        <TillMenu sessionId={sessionId} online={online} waiting={queue.filter((x) => !x.error).length} onLinked={() => setLinked(true)} />
        {(!online || queue.length > 0) && (
          <div className={`till-offline ${queue.some((x) => x.error) ? "bad" : ""}`} role="status">
            <strong>{online ? t("Saved sales") : t("No connection")}</strong>
            <span>{queue.filter((x) => !x.error).length === 1 ? t("{n} sale waiting to be sent", { n: 1 }) : t("{n} sales waiting to be sent", { n: queue.filter((x) => !x.error).length })}{online ? "" : t(". You can keep selling.")}</span>
            {online && queue.some((x) => !x.error) && <button type="button" className="btn ghost small" onClick={() => void sync()}>{t("Send now")}</button>}
            {queue.filter((x) => x.error).map((x) => (
              <div key={x.clientId} className="badge bad msg">{t("{label} ({total}) could not be recorded:", { label: x.label, total: x.total })} {x.error} <button type="button" className="btn ghost small" onClick={() => setQueue(remove(x.clientId))}>{t("Dismiss")}</button></div>
            ))}
          </div>
        )}
        {receipt && (
          <div className="till-receipt" role="status">
            <strong>{receipt.offline ? t("{number} saved on this device", { number: receipt.number }) : t("{number} paid", { number: receipt.number })}</strong>
            <span className="num">{t("Total {amount}", { amount: receipt.total })}{Number(receipt.change) > 0 ? " · " + t("change {amount}", { amount: receipt.change }) : ""}</span>
            {receipt.offline ? <span className="muted">{t("It will be sent when the connection is back.")}</span> : <a href={`/pos/orders/${receipt.orderId}`}>{t("View receipt")}</a>}
          </div>
        )}
        <ul className="till-lines">
          {cart.map((l) => (
            <li key={l.key}>
              <div className="till-line-name"><button type="button" className="till-line-edit" aria-label={t("Line options")} onClick={() => setEditKey(l.key)}>{l.p.name}</button><span className="muted num"> {clean(unit(l))}{l.disc > 0 ? ` −${l.disc}%` : ""}{unit(l) !== l.p.price ? " · " + t("list price") : ""}</span>{(l.note || l.memo) && <div className="muted">{[l.note, l.memo].filter(Boolean).join(" · ")}</div>}</div>
              <div className="till-qty">
                <button type="button" aria-label={t("Less")} onClick={() => bump(l.key, -1)}>−</button>
                <span className="num">{l.qty}</span>
                <button type="button" aria-label={t("More")} onClick={() => bump(l.key, 1)}>+</button>
              </div>
              <div className="num till-line-total">{fmt(lineCents(l))}</div>
              {canDiscount && <input className="till-disc" aria-label={t("Discount %")} inputMode="decimal" placeholder="%" value={l.disc || ""} onChange={(e) => setCart((c) => c.map((x) => (x.key === l.key ? { ...x, disc: Math.min(100, Math.max(0, Number(e.target.value) || 0)) } : x)))} />}
            </li>
          ))}
          {cart.length === 0 && <li className="muted">{t("Tap a product or scan to start a sale.")}</li>}
        </ul>
        <dl className="till-totals num">
          <div><dt>{t("Subtotal")}</dt><dd>{fmt(sub)}</dd></div>
          <div><dt>{t("VAT {rate}%", { rate: taxRate })}</dt><dd>{fmt(tax)}</dd></div>
          <div className="big"><dt>{t("Total")}</dt><dd>{fmt(total)}</dd></div>
        </dl>
        {vouchers && cart.length > 0 && (
          <label className="till-tender">{t("Coupon code")}<input value={coupon} onChange={(e) => setCoupon(e.target.value.toUpperCase())} placeholder="WELCOME20" /></label>
        )}
        {vouchers && cart.length > 0 && (
          <fieldset className="till-vouchers">
            <legend>{t("Gift card or points")}</legend>
            <label className="till-tender">{t("Gift card code")}
              <input value={giftCode} onChange={(e) => { setGiftCode(e.target.value.toUpperCase()); setGiftLeft(undefined); }} onBlur={() => giftCode.trim() && giftBalanceAction(giftCode).then((b) => { setGiftLeft(b); if (b && !giftAmount) setGiftAmount(fmt(Math.min(cents(b), total))); })} placeholder="ABCD-EFGH-JKLM" />
            </label>
            {giftLeft === null && <p className="badge bad msg">{t("Card not found.")}</p>}
            {typeof giftLeft === "string" && <p className="muted num">{t("Left on the card: {amount}", { amount: giftLeft })}</p>}
            <label className="till-tender">{t("Pay from the card")}<input inputMode="decimal" value={giftAmount} onChange={(e) => setGiftAmount(e.target.value)} placeholder="0.00" /></label>
            {loyalty?.enabled && (
              <label className="till-tender">{t("Pay with points ({points} points, each worth {value})", { points: loyalty.points, value: clean(loyalty.pointValue) })}
                <input inputMode="decimal" value={pointsAmount} onChange={(e) => setPointsAmount(e.target.value)} placeholder="0.00" />
              </label>
            )}
            {voucher > 0 && <p className="muted num">{t("Still to pay: {amount}", { amount: fmt(due) })}</p>}
          </fieldset>
        )}
        {error && <p role="alert" className="badge bad msg">{error}</p>}
        {canKeep && (
          <p className="muted"><button type="button" className="btn ghost small" onClick={() => void keepOffline()}>{t("Keep this till available offline")}</button> {keepMsg}</p>
        )}
        <button className="btn lg till-charge" type="button" disabled={pending || cart.length === 0} onClick={() => { setError(""); setPaying(true); }}>{t("Payment")} · {fmt(due)}</button>
      </aside>

      {paying && <PayScreen due={due} customer={<CustomerBox value={member} onChange={setMember} />} pending={pending} error={error} onBack={() => setPaying(false)} onPay={(lines, change, tip) => charge(lines, change, tip)} />}

      {editKey && (() => {
        const l = cart.find((x) => x.key === editKey);
        return l ? <LineOptions name={l.p.name} listPrice={l.p.price} canDiscount={canDiscount} value={{ qty: l.qty, disc: l.disc, price: l.price, memo: l.memo }}
          onSave={(v) => setCart((c) => c.map((x) => (x.key === l.key ? { ...x, ...v } : x)))} onRemove={() => setCart((c) => c.filter((x) => x.key !== l.key))} onClose={() => setEditKey(null)} /> : null;
      })()}

      {askMember && (
        <Modal title={t("Who is the patient?")} onClose={() => setAskMember(null)}>
          <div className="display-choices">
            <p className="muted">{t("{name} needs a prescription: find the patient by phone number.", { name: askMember.name })}</p>
            <CustomerBox value={member} onChange={setMember} />
            <button type="button" className="btn" disabled={!member} onClick={() => { const p = askMember; setAskMember(null); add(p); }}>{t("Continue")}</button>
          </div>
        </Modal>
      )}

      {pick && (
        <div className="sheet-scrim" role="presentation" onClick={() => setPick(null)}>
          <div className="sheet" role="dialog" aria-label={pick.p.name} onClick={(e) => e.stopPropagation()}>
            <h2>{pick.p.name}</h2>
            {pick.p.tracking !== "none" && (
              <fieldset>
                <legend>{t("Batch")}</legend>
                <div className="chips">
                  <button type="button" className={`chip-btn ${chosenLot === "" ? "on" : ""}`} aria-pressed={chosenLot === ""} onClick={() => setChosenLot("")}>{t("Automatic · earliest expiry")}</button>
                  {pick.batches.map((b) => (
                    <button key={b.lotId ?? "none"} type="button" disabled={b.expired} className={`chip-btn ${chosenLot === b.lotId ? "on" : ""} ${b.expired ? "expired" : ""}`} aria-pressed={chosenLot === b.lotId} onClick={() => setChosenLot(b.lotId ?? "")}>
                      {b.code ?? t("no batch")} · {t("{n} left", { n: clean(b.qty) })}{b.expiry ? " · " + (b.expired ? t("EXPIRED") : b.daysLeft! <= 30 ? t("{n} days left", { n: b.daysLeft! }) : b.expiry) : ""}
                    </button>
                  ))}
                </div>
                {pick.batches.some((b) => !b.expired && b.daysLeft !== null && b.daysLeft <= 30) && <p className="muted">{t("Batches close to expiry are marked. The automatic choice sells them first.")}</p>}
              </fieldset>
            )}
            {pick.p.schedule !== "otc" && (
              <fieldset>
                <legend>{pick.p.schedule === "rx" ? t("Prescription (prescription medicine)") : t("Prescription (controlled medicine)")}</legend>
                {pick.rx.length === 0 ? <p className="badge bad msg">{t("This patient has no open prescription for {name}.", { name: pick.p.name })}</p> : (
                  <div className="chips">
                    {pick.rx.map((r) => <button key={r.id} type="button" className={`chip-btn ${chosenRx === r.id ? "on" : ""}`} aria-pressed={chosenRx === r.id} onClick={() => setChosenRx(r.id)}>{t("{number} · {n} left · until {date}", { number: r.number, n: r.remaining, date: r.validUntil })}</button>)}
                  </div>
                )}
              </fieldset>
            )}
            {error && <p role="alert" className="badge bad msg">{error}</p>}
            <div className="actions"><button className="btn" type="button" disabled={pick.p.schedule !== "otc" && pick.rx.length === 0} onClick={confirmPick}>{t("Add to sale")}</button><button className="btn ghost" type="button" onClick={() => setPick(null)}>{t("Cancel")}</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
