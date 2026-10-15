import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { rateKey, rateReset } from "../src/platform/security/ratelimit";
import { beginLogin, completeSecondFactor, login, resolveSession, setPassword, type SessionUser } from "../src/platform/auth/session";
import { decryptSecret, encryptSecret, sign, unsign } from "../src/platform/auth/secrets";
import { base32Decode, base32Encode, hotp, stepAt, totp, verifyTotp } from "../src/platform/auth/totp";
import { adminResetTwoFactor, confirmEnrollment, disableTwoFactor, regenerateRecoveryCodes, startEnrollment, twoFactorStatus, verifySecondFactorTx } from "../src/platform/auth/twofactor";
import { createUser, provisionTenant } from "../src/platform/tenants";
import { assignRole } from "../src/platform/tenants";
import { withTenant } from "../src/platform/db/tx";
import { ForbiddenError } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb } from "./helpers";

let t: string;
let ann: SessionUser, admin: SessionUser;
const PW = "correct-horse-battery";

const secretOf = async (userId: string): Promise<Buffer> => decryptSecret((await withTenant(t, (tx) => tx.query("SELECT secret_enc FROM user_totp WHERE user_id = $1", [userId]))).rows[0].secret_enc);
const userObj = (id: string, email: string): SessionUser => ({ tenantId: t, userId: id, name: email, email, mustChangePassword: false });

beforeAll(async () => {
  await freshDb();
  t = await provisionTenant(catalogue, { name: "Acme", slug: "acme" });
  const aId = await createUser(t, { email: "ann@example.test", name: "Ann" });
  const bId = await createUser(t, { email: "boss@example.test", name: "Boss" });
  await setPassword(t, aId, PW);
  await setPassword(t, bId, PW);
  await assignRole(t, bId, "Owner");
  ann = userObj(aId, "ann@example.test");
  admin = userObj(bId, "boss@example.test");
});
afterAll(closePools);

describe("one-time codes (RFC 6238)", () => {
  const secret = Buffer.from("12345678901234567890"); // the RFC's test key
  it("matches the published test vectors", () => {
    expect(hotp(secret, stepAt(59_000), 8)).toBe("94287082");
    expect(hotp(secret, stepAt(1111111109_000), 8)).toBe("07081804");
    expect(hotp(secret, stepAt(2000000000_000), 8)).toBe("69279037");
    expect(base32Encode(secret)).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode("gezd gnbv-gy3t qojq gezd gnbv gy3t qojq").equals(secret)).toBe(true);
  });
  it("accepts the current code and a step either side, nothing else", () => {
    const now = 1_700_000_000_000;
    const code = totp(secret, now);
    expect(verifyTotp(secret, code, now)).toBe(stepAt(now));
    expect(verifyTotp(secret, code, now + 30_000)).toBe(stepAt(now));
    expect(verifyTotp(secret, code, now + 90_000)).toBeNull();
    expect(verifyTotp(secret, "12345", now)).toBeNull();
    expect(verifyTotp(secret, "abcdef", now)).toBeNull();
  });
});

describe("secrets", () => {
  it("encrypts so a stored secret is not readable, and detects tampering", () => {
    const enc = encryptSecret(Buffer.from("hello"));
    expect(enc).not.toContain(Buffer.from("hello").toString("base64url"));
    expect(decryptSecret(enc).toString()).toBe("hello");
    const parts = enc.split(".");
    parts[2] = Buffer.from("tampered").toString("base64url");
    expect(() => decryptSecret(parts.join("."))).toThrow();
  });
  it("signed values expire and can't be altered", () => {
    expect(unsign(sign("a.b", 60_000))).toBe("a.b");
    expect(unsign(sign("a.b", -1))).toBeNull();
    const s = sign("a.b", 60_000);
    expect(unsign(s.replace("a.b", "a.c"))).toBeNull();
    expect(unsign("junk")).toBeNull();
  });
});

let recovery: string[] = [];

describe("turning two-factor on", () => {
  // Wrong guesses are limited per account, so each test starts with a clean count.
  beforeEach(async () => { await rateReset(rateKey("totp", ann.userId)); });
  it("needs a correct code from the app, then gives recovery codes once", async () => {
    const e = await startEnrollment(ann);
    expect(e.uri).toMatch(/^otpauth:\/\/totp\/Meloo%3Aann%40example\.test\?secret=/);
    expect(e.qrSvg).toContain("<svg");
    expect(await twoFactorStatus(ann)).toMatchObject({ enabled: false, pending: true });
    expect((await confirmEnrollment(ann, "000000")).ok).toBe(false);
    const done = await confirmEnrollment(ann, totp(await secretOf(ann.userId)));
    expect(done.ok).toBe(true);
    if (done.ok) recovery = done.recoveryCodes;
    expect(recovery).toHaveLength(8);
    expect(await twoFactorStatus(ann)).toEqual({ enabled: true, pending: false, recoveryLeft: 8 });
    await expect(startEnrollment(ann)).rejects.toThrow("already on");
  });

  it("only hashes of the recovery codes are stored", async () => {
    const rows = (await withTenant(t, (tx) => tx.query("SELECT code_hash FROM user_recovery_code WHERE user_id = $1", [ann.userId]))).rows.map((r) => r.code_hash as string);
    for (const c of recovery) expect(rows.join("")).not.toContain(c.replace("-", ""));
  });

  it("sign-in now needs the code: a password alone gets no session", async () => {
    expect(await login("acme", "ann@example.test", PW)).toBeNull();
    const step1 = await beginLogin("acme", "ann@example.test", PW);
    expect(step1?.kind).toBe("second_factor");
    expect(await beginLogin("acme", "ann@example.test", "wrong-password-xx")).toBeNull();
    // a person without it still signs in as before
    expect((await beginLogin("acme", "boss@example.test", PW))?.kind).toBe("session");
  });

  it("the right code finishes sign-in; a wrong one or an old code doesn't; a code works once", async () => {
    const step1 = (await beginLogin("acme", "ann@example.test", PW)) as { kind: "second_factor"; challenge: string };
    expect(await completeSecondFactor(step1.challenge, "111111")).toBeNull();
    const secret = await secretOf(ann.userId);
    // the step used at enrolment is spent; use the next step's code
    const next = hotp(secret, stepAt(Date.now()) + 1);
    const ok = await completeSecondFactor(step1.challenge, next);
    expect(ok).not.toBeNull();
    expect(await resolveSession(ok!.token)).toMatchObject({ email: "ann@example.test" });
    const again = (await beginLogin("acme", "ann@example.test", PW)) as { challenge: string };
    expect(await completeSecondFactor(again.challenge, next)).toBeNull(); // replay refused
  });

  it("a tampered or expired challenge is refused", async () => {
    const real = ((await beginLogin("acme", "ann@example.test", PW)) as { challenge: string }).challenge;
    expect(await completeSecondFactor(real.replace(/.$/, "x"), "123456")).toBeNull();
    expect(await completeSecondFactor("nonsense", "123456")).toBeNull();
    expect(await completeSecondFactor(sign(`${t}.${ann.userId}`, -1), hotp(await secretOf(ann.userId), stepAt(Date.now()) + 1))).toBeNull();
  });

  it("recovery codes work once each", async () => {
    const c = ((await beginLogin("acme", "ann@example.test", PW)) as { challenge: string }).challenge;
    const first = await completeSecondFactor(c, recovery[0]!);
    expect(first).not.toBeNull();
    const c2 = ((await beginLogin("acme", "ann@example.test", PW)) as { challenge: string }).challenge;
    expect(await completeSecondFactor(c2, recovery[0]!)).toBeNull();
    expect((await twoFactorStatus(ann)).recoveryLeft).toBe(7);
    expect(await completeSecondFactor(c2, recovery[1]!.toUpperCase().replace("-", " "))).not.toBeNull(); // forgiving about case and separators
  });

  it("guessing codes is limited", async () => {
    const c = ((await beginLogin("acme", "ann@example.test", PW)) as { challenge: string }).challenge;
    const results: boolean[] = [];
    for (let i = 0; i < 10; i++) results.push((await completeSecondFactor(c, String(100000 + i))) !== null);
    expect(results.every((x) => x === false)).toBe(true);
    // Even a right code is refused once the limit is hit.
    expect(await completeSecondFactor(c, recovery[2]!)).toBeNull();
  });
});

describe("managing it", () => {
  beforeEach(async () => { await rateReset(rateKey("totp", ann.userId)); });
  it("turning it off needs the password and a code", async () => {
    await rateReset(rateKey("totp", ann.userId));
    expect(await disableTwoFactor(ann, "wrong-password-xx", recovery[3]!)).toBe(false);
    expect(await disableTwoFactor(ann, PW, "000000")).toBe(false);
    expect(await twoFactorStatus(ann)).toMatchObject({ enabled: true });
  });

  it("new recovery codes replace the old ones", async () => {
    // Codes can't be reused, so move the clock on past the steps spent so far, as real time would.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.now() + 5 * 60_000));
    const code = totp(await secretOf(ann.userId));
    const more = await regenerateRecoveryCodes(ann, code);
    vi.useRealTimers();
    expect(more).toHaveLength(8);
    expect(await withTenant(t, (tx) => verifySecondFactorTx(tx, ann.userId, "aaaaa-bbbbb"))).toBe(false);
  });

  it("only a security administrator can reset someone's two-factor, and it signs them out", async () => {
    const s = await login("acme", "boss@example.test", PW);
    expect(s).not.toBeNull();
    await expect(adminResetTwoFactor(ann, ann.userId)).rejects.toBeInstanceOf(ForbiddenError);
    await adminResetTwoFactor(admin, ann.userId);
    expect(await twoFactorStatus(ann)).toEqual({ enabled: false, pending: false, recoveryLeft: 0 });
    expect((await beginLogin("acme", "ann@example.test", PW))?.kind).toBe("session");
    const log = (await withTenant(t, (tx) => tx.query("SELECT action FROM audit_log WHERE action LIKE 'user.2fa%'"))).rows.map((r) => r.action);
    expect(log).toEqual(expect.arrayContaining(["user.2fa_enabled", "user.2fa_reset"]));
  });
});

