import type { Tx } from "../db/pool";
import { withTenant } from "../db/tx";
import { UserError } from "../errors";
import { assertGroup, type Ctx } from "../security/authorize";
import { DEFAULT_POLICY, type PasswordPolicy } from "./password";

export interface SignInPolicy extends PasswordPolicy { idleMinutes: number | null }

/** The company's sign-in policy, or the baseline when none was set. */
export async function loadPolicyTx(tx: Tx): Promise<SignInPolicy> {
  const r = await tx.query("SELECT min_length, require_mixed_case, require_digit, require_symbol, idle_minutes FROM auth_policy LIMIT 1");
  const x = r.rows[0];
  return x ? { minLength: x.min_length, requireMixedCase: x.require_mixed_case, requireDigit: x.require_digit, requireSymbol: x.require_symbol, idleMinutes: x.idle_minutes } : { ...DEFAULT_POLICY, idleMinutes: null };
}

export async function getPolicy(ctx: Ctx): Promise<SignInPolicy> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertGroup(tx, ctx.userId, "base.security_admin");
    return loadPolicyTx(tx);
  });
}

/** Change the policy. It only applies to passwords set from now on, and to sessions from the next time they are used. */
export async function setPolicy(ctx: Ctx, input: { minLength: number; requireMixedCase: boolean; requireDigit: boolean; requireSymbol: boolean; idleMinutes: number | null }): Promise<void> {
  const min = Math.trunc(input.minLength);
  if (!(min >= 10 && min <= 64)) throw new UserError("Passwords must be at least 10 characters, and the minimum can be at most 64.");
  const idle = input.idleMinutes === null ? null : Math.trunc(input.idleMinutes);
  if (idle !== null && !(idle >= 5 && idle <= 1440)) throw new UserError("Sign people out after between 5 minutes and 24 hours, or leave it empty.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertGroup(tx, ctx.userId, "base.security_admin");
    await tx.query(
      `INSERT INTO auth_policy (tenant_id, min_length, require_mixed_case, require_digit, require_symbol, idle_minutes, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (tenant_id) DO UPDATE SET min_length = EXCLUDED.min_length, require_mixed_case = EXCLUDED.require_mixed_case, require_digit = EXCLUDED.require_digit,
         require_symbol = EXCLUDED.require_symbol, idle_minutes = EXCLUDED.idle_minutes, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [ctx.tenantId, min, input.requireMixedCase, input.requireDigit, input.requireSymbol, idle, ctx.userId],
    );
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'auth.policy.set','auth_policy',$3,$4)", [ctx.tenantId, ctx.userId, ctx.tenantId, JSON.stringify({ min, idle })]);
  });
}
