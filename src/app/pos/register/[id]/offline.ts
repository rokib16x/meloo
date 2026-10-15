import type { CheckoutInput } from "@modules/pos/service";

/**
 * Sales made while the connection was down, kept on this device until they can be sent. Each carries the id the till made for
 * it, so sending one twice (a reply that got lost) never rings it up twice.
 */
export interface QueuedSale { clientId: string; at: string; label: string; total: string; input: CheckoutInput; error?: string }
const KEY = "meloo.offline.sales";

export function loadQueue(): QueuedSale[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]") as QueuedSale[];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
export function saveQueue(q: QueuedSale[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(q));
  } catch {
    // Storage full or blocked: the sale then stays on screen only; the till says so.
  }
}
export function enqueue(sale: QueuedSale): QueuedSale[] {
  const q = [...loadQueue(), sale];
  saveQueue(q);
  return q;
}
export function remove(clientId: string): QueuedSale[] {
  const q = loadQueue().filter((s) => s.clientId !== clientId);
  saveQueue(q);
  return q;
}
export function flag(clientId: string, error: string | undefined): QueuedSale[] {
  const q = loadQueue().map((s) => (s.clientId === clientId ? { ...s, error } : s));
  saveQueue(q);
  return q;
}
