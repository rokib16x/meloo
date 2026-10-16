import type { Tx } from "@/platform/db/pool";

/**
 * Other apps add to what a customer owes. Invoicing registers the unpaid invoices here (see sales_billing), and a provider only counts
 * for companies that have its app switched on. This file imports nothing from the module graph on purpose: the glue module registers at load time,
 * so the registry must exist before anything else in the graph is evaluated.
 */
export type Exposure = (tx: Tx, customerId: string) => Promise<string>;
const holder = globalThis as unknown as { __salesExposure?: { module: string; fn: Exposure }[] };
export const exposureProviders = () => (holder.__salesExposure ??= []);
export function registerCreditExposure(module: string, fn: Exposure): void {
  if (!exposureProviders().some((p) => p.module === module)) exposureProviders().push({ module, fn });
}
