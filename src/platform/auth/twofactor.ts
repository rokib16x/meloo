import { createHash, randomBytes } from "node:crypto";
import QRCode from "qrcode";
import type { Tx } from "../db/pool";
import { withTenant } from "../db/tx";
import { assertGroup } from "../security/authorize";
import { verifyPassword } from "./password";
import { decryptSecret, encryptSecret } from "./secrets";
import type { SessionUser } from "./session";
import { base32Encode, newSecret, otpauthUri, stepAt, verifyTotp } from "./totp";

const RECOVERY_CODES = 8;
const sha = (s: string) => createHash("sha256").update(s.toLowerCase().replace(/[\s-]/g, "")).digest("hex");

export interface TwoFactorStatus { enabled: boolean; pending: boolean; recoveryLeft: number }

export async function hasTwoFactorTx(tx: Tx, userId: string): Promise<boolean> {
  return !!(await tx.query("SELECT 1 FROM user_totp WHERE user_id = $1 AND confirmed_at IS NOT NULL", [userId])).rowCount;
}

export async function twoFactorStatus(user: SessionUser): Promise<TwoFactorStatus> {
  return withTenant(user.tenantId, async (tx) => {
    const t = (await tx.query("SELECT confirmed_at FROM user_totp WHERE user_id = $1", [user.userId])).rows[0];
    const left = (await tx.query("SELECT count(*)::int AS n FROM user_recovery_code WHERE user_id = $1 AND used_at IS NULL", [user.userId])).rows[0].n as number;
    return { enabled: !!t?.confirmed_at, pending: !!t && !t.confirmed_at, recoveryLeft: left };
  });
}

export interface Enrollment { secret: string; uri: string; qrSvg: string }

/** Begin turning two-factor on: a fresh secret, shown once as text and as a QR code. It only counts once a code from the app is confirmed. */
export async function startEnrollment(user: SessionUser): Promise<Enrollment> {
  const secret = newSecret();
  await withTenant(user.tenantId, async (tx) => {
    if (await hasTwoFactorTx(tx, user.userId)) throw new Error("Two-factor sign-in is already on.");
    await tx.query("DELETE FROM user_totp WHERE user_id = $1", [user.userId]);
    await tx.query("INSERT INTO user_totp (tenant_id, user_id, secret_enc) VALUES ($1,$2,$3)", [user.tenantId, user.userId, encryptSecret(secret)]);
  });
  const uri = otpauthUri(secret, user.email);
  return { secret: base32Encode(secret).replace(/(.{4})/g, "$1 ").trim(), uri, qrSvg: await QRCode.toString(uri, { type: "svg", margin: 1, width: 192 }) };
}

function makeRecoveryCodes(): string[] {
  return Array.from({ length: RECOVERY_CODES }, () => {
    const raw = randomBytes(5).toString("hex"); // 10 hex characters
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}

async function storeRecoveryCodes(tx: Tx, tenantId: string, userId: string, codes: string[]): Promise<void> {
  await tx.query("DELETE FROM user_recovery_code WHERE user_id = $1", [userId]);
  for (const c of codes) await tx.query("INSERT INTO user_recovery_code (tenant_id, user_id, code_hash) VALUES ($1,$2,$3)", [tenantId, userId, sha(c)]);
}

/** Check the first code from the app. If right, two-factor is on, and the person gets their recovery codes, shown once. */
export async function confirmEnrollment(user: SessionUser, code: string): Promise<{ ok: true; recoveryCodes: string[] } | { ok: false }> {
  return withTenant(user.tenantId, async (tx) => {
    const t = (await tx.query("SELECT secret_enc, confirmed_at FROM user_totp WHERE user_id = $1 FOR UPDATE", [user.userId])).rows[0];
    if (!t || t.confirmed_at) return { ok: false as const };
    const step = verifyTotp(decryptSecret(t.secret_enc), code);
    if (step === null) return { ok: false as const };
    await tx.query("UPDATE user_totp SET confirmed_at = now(), last_step = $2 WHERE user_id = $1", [user.userId, step]);
    const codes = makeRecoveryCodes();
    await storeRecoveryCodes(tx, user.tenantId, user.userId, codes);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'user.2fa_enabled','user',$3)", [user.tenantId, user.userId, user.userId]);
    return { ok: true as const, recoveryCodes: codes };
  });
}

/**
 * A code from the app (each used once) or a recovery code (each used once, then gone). Used at sign-in and before sensitive changes.
 */
export async function verifySecondFactorTx(tx: Tx, userId: string, input: string): Promise<boolean> {
  const t = (await tx.query("SELECT secret_enc, last_step FROM user_totp WHERE user_id = $1 AND confirmed_at IS NOT NULL FOR UPDATE", [userId])).rows[0];
  if (!t) return false;
  const text = input.trim();
  if (/^\d{3}\s?\d{3}$/.test(text)) {
    const step = verifyTotp(decryptSecret(t.secret_enc), text);
    if (step === null || step <= Number(t.last_step)) return false; // wrong, or already used
    await tx.query("UPDATE user_totp SET last_step = $2 WHERE user_id = $1", [userId, step]);
    return true;
  }
  const r = await tx.query("UPDATE user_recovery_code SET used_at = now() WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL", [userId, sha(text)]);
  return r.rowCount === 1;
}

/** Turn two-factor off. Needs the password and a current code, so a borrowed, unlocked session can't remove it. */
export async function disableTwoFactor(user: SessionUser, password: string, code: string): Promise<boolean> {
  return withTenant(user.tenantId, async (tx) => {
    const p = (await tx.query("SELECT password_hash FROM app_user WHERE id = $1", [user.userId])).rows[0];
    if (!(await verifyPassword(password, p?.password_hash ?? null))) return false;
    if (!(await verifySecondFactorTx(tx, user.userId, code))) return false;
    await tx.query("DELETE FROM user_recovery_code WHERE user_id = $1", [user.userId]);
    await tx.query("DELETE FROM user_totp WHERE user_id = $1", [user.userId]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'user.2fa_disabled','user',$3)", [user.tenantId, user.userId, user.userId]);
    return true;
  });
}

/** New recovery codes (the old ones stop working). Needs a current code. */
export async function regenerateRecoveryCodes(user: SessionUser, code: string): Promise<string[] | null> {
  return withTenant(user.tenantId, async (tx) => {
    if (!(await verifySecondFactorTx(tx, user.userId, code))) return null;
    const codes = makeRecoveryCodes();
    await storeRecoveryCodes(tx, user.tenantId, user.userId, codes);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'user.2fa_codes_regenerated','user',$3)", [user.tenantId, user.userId, user.userId]);
    return codes;
  });
}

/** A security administrator removes someone's two-factor (lost phone and recovery codes). Recorded in the activity log, and the person's sessions end. */
export async function adminResetTwoFactor(actor: SessionUser, targetUserId: string): Promise<void> {
  await withTenant(actor.tenantId, async (tx) => {
    await assertGroup(tx, actor.userId, "base.security_admin");
    await tx.query("DELETE FROM user_recovery_code WHERE user_id = $1", [targetUserId]);
    await tx.query("DELETE FROM user_totp WHERE user_id = $1", [targetUserId]);
    await tx.query("DELETE FROM session WHERE user_id = $1", [targetUserId]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'user.2fa_reset','user',$3)", [actor.tenantId, actor.userId, targetUserId]);
  });
}

export { stepAt };
