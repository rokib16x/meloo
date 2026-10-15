import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { check, isoDate } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const CURRENCY = "accounting.currency";

export interface CurrencyRow { code: string; name: string; symbol: string | null; is_base: boolean; is_active: boolean; latest_rate: string | null; latest_date: string | null }

export async function baseCurrencyTx(tx: Tx): Promise<string> {
  return ((await tx.query("SELECT base_code FROM company_currency")).rows[0]?.base_code as string | undefined) ?? "BDT";
}

/**
 * The rate to use for a currency on a date: the one set for that day, else the most recent before it.
 * The base currency is always 1. A currency with no rate yet is an error the person can fix.
 */
export async function rateOnTx(tx: Tx, code: string, date: string): Promise<string> {
  if (code === (await baseCurrencyTx(tx))) return "1";
  const r = await tx.query("SELECT rate::text FROM currency_rate WHERE code = $1 AND rate_date <= $2::date ORDER BY rate_date DESC LIMIT 1", [code, date]);
  if (!r.rows[0]) throw new UserError(`There is no exchange rate for ${code} on or before ${date}. Add one under Accounting → Currencies.`);
  return r.rows[0].rate as string;
}

export async function listCurrencies(ctx: Ctx): Promise<CurrencyRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CURRENCY, "read");
    return (
      await tx.query(
        `SELECT c.code, c.name, c.symbol, c.is_active, c.code = (SELECT base_code FROM company_currency) AS is_base,
                (SELECT rate::text FROM currency_rate r WHERE r.code = c.code ORDER BY rate_date DESC LIMIT 1) AS latest_rate,
                (SELECT rate_date::text FROM currency_rate r WHERE r.code = c.code ORDER BY rate_date DESC LIMIT 1) AS latest_date
           FROM currency c ORDER BY is_base DESC, c.code`,
      )
    ).rows;
  });
}

export async function addCurrency(ctx: Ctx, input: { code: string; name: string; symbol?: string }): Promise<void> {
  const d = check(z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Use the three-letter code, like USD."), name: z.string().trim().min(1, "Enter a name.").max(60), symbol: z.string().trim().max(5).optional() }), input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CURRENCY, "create");
    await tx.query("INSERT INTO currency (tenant_id, code, name, symbol) VALUES ($1,$2,$3,$4)", [ctx.tenantId, d.code, d.name, d.symbol || null]);
  }).catch((e) => {
    if (uniqueViolation(e)) throw new UserError("That currency is already added.");
    throw e;
  });
}

/** Say what one unit of a currency is worth in the base currency on a day. Saying it again for the same day replaces it. */
export async function setRate(ctx: Ctx, input: { code: string; date: string; rate: string }): Promise<void> {
  const d = check(z.object({ code: z.string().trim().toUpperCase(), date: isoDate, rate: z.string().trim().regex(/^\d{1,12}(\.\d{1,8})?$/, "Enter the rate as a number like 110.25.").refine((v) => Number(v) > 0, "The rate must be more than zero.") }), input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CURRENCY, "write");
    if (d.code === (await baseCurrencyTx(tx))) throw new UserError("The base currency is always 1.");
    const c = await tx.query("SELECT 1 FROM currency WHERE code = $1 AND is_active", [d.code]);
    if (!c.rowCount) throw new UserError("Add the currency first.");
    await tx.query("INSERT INTO currency_rate (tenant_id, code, rate_date, rate) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id, code, rate_date) DO UPDATE SET rate = EXCLUDED.rate", [ctx.tenantId, d.code, d.date, d.rate]);
  });
}

export async function setCurrencyActive(ctx: Ctx, code: string, active: boolean): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CURRENCY, "write");
    if (code === (await baseCurrencyTx(tx)) && !active) throw new UserError("The base currency can't be turned off.");
    await tx.query("UPDATE currency SET is_active = $2 WHERE code = $1", [code, active]);
  });
}

export async function activeCurrencies(ctx: Ctx): Promise<{ code: string; name: string; is_base: boolean }[]> {
  return (await listCurrencies(ctx)).filter((c) => c.is_active).map((c) => ({ code: c.code, name: c.name, is_base: c.is_base }));
}
