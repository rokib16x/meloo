import type { Tx } from "./db/pool";
import type { Ctx } from "./security/authorize";
import { queueWebhooks } from "./webhooks";

/**
 * In-process events that run inside the caller's transaction, so a document and everything it triggers
 * (stock movement -> ledger entry, invoice -> order status) commit together or not at all.
 * A handler belongs to a module and only runs for companies that have that module installed and active.
 */
export type EventHandler = (tx: Tx, ctx: Ctx, payload: never) => Promise<void>;

interface Registration {
  module: string;
  key: string;
  handler: (tx: Tx, ctx: Ctx, payload: any) => Promise<void>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const holder = globalThis as unknown as { __melooEvents?: Map<string, Registration[]> };
const registry = (): Map<string, Registration[]> => (holder.__melooEvents ??= new Map());

/**
 * Listen to an event for a module. A module has one handler per event unless it gives its extra handlers a `key`: registering the same (event, module, key)
 * again replaces the earlier one. That matters because the server can load a module's code more than once (separate bundles for pages and actions, hot reload),
 * and every copy registers itself: without this a handler would run once per copy and, say, count an invoiced quantity twice.
 */
export function onEvent<P>(name: string, module: string, handler: (tx: Tx, ctx: Ctx, payload: P) => Promise<void>, key = ""): void {
  const list = registry().get(name) ?? [];
  const at = list.findIndex((r) => r.module === module && r.key === key);
  if (at >= 0) list[at] = { module, key, handler };
  else list.push({ module, key, handler });
  registry().set(name, list);
}

export async function emit<P>(tx: Tx, ctx: Ctx, name: string, payload: P): Promise<void> {
  await queueWebhooks(tx, ctx.tenantId, name, payload);
  const list = registry().get(name) ?? [];
  if (!list.length) return;
  const active = await tx.query("SELECT module FROM module_state WHERE state = 'installed'");
  const on = new Set(active.rows.map((r) => r.module as string));
  for (const r of list) if (on.has(r.module)) await r.handler(tx, ctx, payload);
}
