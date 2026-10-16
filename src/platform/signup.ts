import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { catalogue } from "../../modules";
import { applyBundle } from "@/bundles/apply";
import { getBundle } from "@/bundles";
import { appPool } from "./db/pool";
import { withTenant } from "./db/tx";
import { UserError } from "./errors";
import { checkPasswordPolicy, hashPassword } from "./auth/password";
import { openSessionForNewUser, type Login } from "./auth/session";
import { envTransport } from "./mail/outbox";
import { installModules } from "./modules/installer";
import { resolveInstall } from "./modules/resolver";
import { rateKey, rateLimit, type Limit } from "./security/ratelimit";
import { assignRole, createUser, findTenantId, provisionTenant } from "./tenants";

export const CODE_TTL_MS = 15 * 60 * 1000;
export const MAX_CODE_TRIES = 5;

/** Per address and per email, so one machine or one inbox cannot flood the system; plus one limit for everybody. */
export const SIGNUP_PER_ADDRESS: Limit = { limit: 6, windowSec: 60 * 60 };
export const SIGNUP_PER_EMAIL: Limit = { limit: 3, windowSec: 60 * 60 };
export const SIGNUP_EVERYONE: Limit = { limit: 300, windowSec: 60 * 60 };
export const CONFIRM_PER_ADDRESS: Limit = { limit: 30, windowSec: 60 * 60 };
export const SLUG_CHECK_PER_ADDRESS: Limit = { limit: 120, windowSec: 10 * 60 };

/** Names that would collide with a page of ours or look like us. */
const RESERVED = new Set(["admin", "api", "app", "apps", "www", "login", "logout", "signup", "trial", "support", "help", "mail", "static", "meloo", "root", "demo", "test", "w", "d", "e", "g", "m", "q", "s", "portal", "account", "settings"]);

export const SIZES = ["1-5", "6-20", "21-50", "51-250", "251+"] as const;
export const INTERESTS = ["own", "services", "learning"] as const;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** A company code from a name: lower case letters, digits and single hyphens. */
export function slugify(name: string): string {
  return name.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/, "");
}

export function slugProblem(slug: string): string | null {
  if (slug.length < 3) return "Use at least 3 letters or digits for the company code.";
  if (slug.length > 32 || !/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(slug)) return "The company code can have small letters, digits and hyphens only.";
  if (RESERVED.has(slug)) return "That company code is taken.";
  return null;
}

export async function slugAvailable(slug: string): Promise<boolean> {
  if (slugProblem(slug)) return false;
  return !(await findTenantId(slug));
}

const Details = z.object({
  name: z.string().trim().min(2, "Enter your name.").max(120),
  company: z.string().trim().min(2, "Enter your company name.").max(120),
  slug: z.string().trim().toLowerCase(),
  email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(200),
  password: z.string(),
  country: z.string().trim().max(80).default(""),
  language: z.enum(["en", "bn"]).default("en"),
  size: z.enum(SIZES).default("1-5"),
  interest: z.enum(INTERESTS).default("own"),
  bundle: z.string().max(40).optional(),
  demo: z.boolean().default(false),
  apps: z.array(z.string().max(40)).max(80),
});
export type SignupInput = z.input<typeof Details>;

/** What was asked for, checked against the catalogue: only real apps, with no conflicts. */
function plan(input: { bundle?: string; apps: string[] }): { modules: string[]; bundle?: string } {
  const bundle = input.bundle ? getBundle(input.bundle) : undefined;
  if (input.bundle && !bundle) throw new UserError("That business type doesn't exist.");
  const modules = bundle ? bundle.modules : input.apps;
  if (!modules.length) throw new UserError("Choose at least one app.");
  for (const m of modules) if (!catalogue.get(m)?.application) throw new UserError("One of the chosen apps doesn't exist.");
  const resolved = resolveInstall(catalogue, new Set(["base"]), new Set(), modules);
  if (resolved.conflicts.length) throw new UserError(resolved.conflicts.join(" "));
  return { modules: [...modules], bundle: bundle?.id };
}

export type StartResult = { ok: true; id: string; devCode?: string } | { ok: false; error: string };

/**
 * First half of sign-up: check the details, keep them with a code that expires, and mail the code. Nothing is created yet, so
 * a request that is never confirmed leaves no company behind.
 */
export async function startSignup(raw: SignupInput, address: string): Promise<StartResult> {
  const parsed = Details.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]!.message };
  const d = parsed.data;
  const email = d.email;
  for (const [key, limit] of [
    [rateKey("signup-ip", address), SIGNUP_PER_ADDRESS],
    [rateKey("signup-email", email), SIGNUP_PER_EMAIL],
    [rateKey("signup-all", "all"), SIGNUP_EVERYONE],
  ] as const) {
    if (!(await rateLimit(key, limit)).ok) return { ok: false, error: "Too many sign-ups from here. Try again in an hour." };
  }
  const bad = checkPasswordPolicy(d.password) ?? slugProblem(d.slug);
  if (bad) return { ok: false, error: bad };
  let chosen: ReturnType<typeof plan>;
  try {
    chosen = plan(d);
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    throw e;
  }
  if (!(await slugAvailable(d.slug))) return { ok: false, error: "That company code is taken. Choose another." };

  const transport = await envTransport();
  if (!transport && process.env.NODE_ENV === "production") return { ok: false, error: "Sign-up by email isn't set up on this server yet. Ask the administrator." };

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const { password, ...rest } = d;
  const details = { ...rest, modules: chosen.modules, bundle: chosen.bundle, passwordHash: await hashPassword(password) };
  const pool = appPool();
  await pool.query("DELETE FROM pending_signup WHERE email = $1 OR expires_at < now()", [email]);
  const r = await pool.query("INSERT INTO pending_signup (email, code_hash, details, expires_at) VALUES ($1,'',$2,$3) RETURNING id", [email, JSON.stringify(details), new Date(Date.now() + CODE_TTL_MS)]);
  const id = r.rows[0].id as string;
  await pool.query("UPDATE pending_signup SET code_hash = $2 WHERE id = $1", [id, sha256(`${id}:${code}`)]);

  const text = `Hello ${d.name},\n\nYour Meloo code is ${code}. Type it on the sign-up page within 15 minutes to create ${d.company}.\n\nIf you didn't ask for this, ignore this message: nothing is created until the code is entered.\n`;
  if (transport) {
    try {
      await transport({ to: email, subject: `${code} is your Meloo code`, text });
    } catch {
      await pool.query("DELETE FROM pending_signup WHERE id = $1", [id]);
      return { ok: false, error: "We couldn't send the email. Check the address and try again." };
    }
    return { ok: true, id };
  }
  // No mail server in development: say the code in the server log and on the page.
  console.log(`[signup] code for ${email}: ${code}`);
  return { ok: true, id, devCode: code };
}

export type ConfirmResult = { ok: true; login: Login; bundle?: string } | { ok: false; error: string; gone?: boolean };

/** Second half: the right code makes the company, its first user (the owner), the chosen apps and a session. */
export async function confirmSignup(id: string, code: string, address: string): Promise<ConfirmResult> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "This sign-up has expired. Start again.", gone: true };
  if (!(await rateLimit(rateKey("signup-confirm-ip", address), CONFIRM_PER_ADDRESS)).ok) return { ok: false, error: "Too many attempts. Try again later." };
  const pool = appPool();
  // Count the try first, and atomically, so parallel guesses cannot beat the limit.
  const row = (await pool.query("UPDATE pending_signup SET attempts = attempts + 1 WHERE id = $1 AND expires_at > now() AND attempts < $2 RETURNING code_hash, details", [id, MAX_CODE_TRIES])).rows[0] as { code_hash: string; details: Record<string, any> } | undefined;
  if (!row) {
    await pool.query("DELETE FROM pending_signup WHERE id = $1 AND (expires_at <= now() OR attempts >= $2)", [id, MAX_CODE_TRIES]);
    return { ok: false, error: "This sign-up has expired or had too many wrong codes. Start again.", gone: true };
  }
  const given = Buffer.from(sha256(`${id}:${code.replace(/\s/g, "")}`));
  const want = Buffer.from(row.code_hash);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return { ok: false, error: "That code isn't right. Check it and try again." };

  // Claim the request: only one confirm can get past this line.
  const claimed = await pool.query("DELETE FROM pending_signup WHERE id = $1", [id]);
  if (claimed.rowCount !== 1) return { ok: false, error: "This sign-up was already used.", gone: true };
  const d = row.details;
  if (!(await slugAvailable(d.slug))) return { ok: false, error: "That company code was taken while you waited. Start again with another.", gone: true };

  const tenantId = await provisionTenant(catalogue, { name: d.company, slug: d.slug });
  const ownerId = await createUser(tenantId, { email: d.email, name: d.name });
  await withTenant(tenantId, async (tx) => {
    await tx.query("UPDATE app_user SET password_hash = $2, locale = $3 WHERE id = $1", [ownerId, d.passwordHash, d.language]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'signup.done','user',$3,$4)", [tenantId, ownerId, ownerId, JSON.stringify({ country: d.country, size: d.size, interest: d.interest })]);
  });
  await assignRole(tenantId, ownerId, "Owner");
  if (d.bundle) {
    await applyBundle(tenantId, d.bundle, { actorId: ownerId, withDemo: d.demo === true });
  } else {
    const done = await installModules(tenantId, catalogue, d.modules, ownerId);
    // Someone who picked apps by hand gets every role those apps define, so the first screen is not empty. Outside roles are left out.
    const roles = new Set(done.steps.flatMap((s) => (catalogue.get(s.name)?.roles ?? []).map((r) => r.name)));
    for (const r of roles) if (!OUTSIDE_ROLES.has(r)) await assignRole(tenantId, ownerId, r);
  }
  return { ok: true, login: await openSessionForNewUser(tenantId, ownerId), bundle: d.bundle };
}

/** Roles for people outside the company (customers, franchisees): never given to the owner by default. */
const OUTSIDE_ROLES = new Set(["Portal Customer", "Franchisee"]);
