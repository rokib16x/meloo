import type { Tx } from "../db/pool";
import { withTenant } from "../db/tx";
import { checkPasswordPolicy, PasswordPolicyError } from "../auth/password";
import { setPasswordTx } from "../auth/session";
import { INVITE_TTL_MS, issueLinkTx } from "../auth/reset";
import { queueMail } from "../mail/outbox";
import { renderMail } from "../mail/templates";
import { randomBytes } from "node:crypto";
import { assertGroup, type Ctx } from "../security/authorize";

/** A problem the person can fix (bad input, last admin, name taken). Message is safe to show. */
export class IdentityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IdentityError";
  }
}

const SECURITY_ADMIN = "base.security_admin";
const APPS_ADMIN = "base.apps_admin";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface UserRow {
  id: string;
  email: string;
  name: string;
  isActive: boolean;
  mustChangePassword: boolean;
  locked: boolean;
  roles: { id: string; name: string; scopeId: string | null; scopeName: string | null }[];
}
/** A role given company-wide (scopeId null) or for one region/outlet and everything inside it. */
export type RoleAssignment = string | { roleId: string; scopeId: string | null };
export interface GroupRow {
  id: string;
  key: string;
  label: string;
  module: string;
  /** Can be given for one region or outlet only. */
  scopable: boolean;
}
export interface RoleRow {
  id: string;
  name: string;
  /** Roles shipped by a module are read-only; create a custom role to adjust access. */
  module: string | null;
  groups: GroupRow[];
  userCount: number;
}

/** Every change runs as the actor, inside one transaction, serialised per tenant. */
async function asAdmin<T>(actor: Ctx, fn: (tx: Tx) => Promise<T>, opts: { mutates: boolean }): Promise<T> {
  return withTenant(actor.tenantId, async (tx) => {
    await assertGroup(tx, actor.userId, SECURITY_ADMIN);
    if (opts.mutates) await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`identity:${actor.tenantId}`]);
    try {
      const result = await fn(tx);
      if (opts.mutates) await assertAdminsRemain(tx);
      return result;
    } catch (e) {
      if (e instanceof PasswordPolicyError) throw new IdentityError(e.message);
      throw e;
    }
  });
}

/** After any change at least one active person must still be able to manage apps and to manage access. */
async function assertAdminsRemain(tx: Tx): Promise<void> {
  for (const [key, what] of [
    [APPS_ADMIN, "manage apps"],
    [SECURITY_ADMIN, "manage users and roles"],
  ] as const) {
    const r = await tx.query(
      `WITH RECURSIVE ug(user_id, group_id) AS (
         SELECT ur.user_id, rg.group_id FROM user_role ur JOIN role_group rg ON rg.role_id = ur.role_id WHERE ur.scope_id IS NULL
         UNION
         SELECT ug.user_id, i.implied_group_id FROM ug JOIN perm_group_implies i ON i.group_id = ug.group_id
       )
       SELECT count(DISTINCT ug.user_id)::int AS n
         FROM ug JOIN perm_group g ON g.id = ug.group_id JOIN app_user u ON u.id = ug.user_id
        WHERE g.key = $1 AND u.is_active`,
      [key],
    );
    if (r.rows[0].n < 1) throw new IdentityError(`That would leave nobody who can ${what}. Give the permission to someone else first.`);
  }
}

async function audit(tx: Tx, actor: Ctx, action: string, entity: string, entityId: string, detail: object = {}): Promise<void> {
  await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,$3,$4,$5,$6)", [
    actor.tenantId,
    actor.userId,
    action,
    entity,
    entityId,
    JSON.stringify(detail),
  ]);
}

async function existingIds(tx: Tx, table: "role" | "perm_group", ids: string[]): Promise<void> {
  const unique = [...new Set(ids)];
  if (!unique.length) return;
  const r = await tx.query(`SELECT count(*)::int AS n FROM ${table} WHERE id = ANY($1::uuid[])`, [unique]);
  if (r.rows[0].n !== unique.length) throw new IdentityError("One of the selected items no longer exists.");
}

// ---------------------------------------------------------------- reading

export function listUsers(actor: Ctx): Promise<UserRow[]> {
  return asAdmin(
    actor,
    async (tx) => {
      const { rows } = await tx.query(
        `SELECT u.id, u.email, u.name, u.is_active, u.must_change_password,
                (u.locked_until IS NOT NULL AND u.locked_until > now()) AS locked,
                COALESCE(json_agg(json_build_object('id', r.id, 'name', r.name, 'scopeId', ur.scope_id, 'scopeName', o.name) ORDER BY r.name, o.name) FILTER (WHERE r.id IS NOT NULL), '[]') AS roles
           FROM app_user u LEFT JOIN user_role ur ON ur.user_id = u.id LEFT JOIN role r ON r.id = ur.role_id LEFT JOIN outlet o ON o.id = ur.scope_id
          GROUP BY u.id ORDER BY lower(u.name), u.email`,
      );
      return rows.map((r) => ({ id: r.id, email: r.email, name: r.name, isActive: r.is_active, mustChangePassword: r.must_change_password, locked: r.locked, roles: r.roles }));
    },
    { mutates: false },
  );
}

export function listGroups(actor: Ctx): Promise<GroupRow[]> {
  return asAdmin(
    actor,
    async (tx) => {
      const { rows } = await tx.query(
        `SELECT g.id, g.key, g.label, g.module, g.scopable FROM perm_group g
           JOIN module_state ms ON ms.module = g.module AND ms.state = 'installed'
          ORDER BY g.module, g.key`,
      );
      return rows as GroupRow[];
    },
    { mutates: false },
  );
}

export function listRoles(actor: Ctx): Promise<RoleRow[]> {
  return asAdmin(
    actor,
    async (tx) => {
      const { rows } = await tx.query(
        `SELECT r.id, r.name, r.module,
                (SELECT count(*)::int FROM user_role ur WHERE ur.role_id = r.id) AS user_count,
                COALESCE((SELECT json_agg(json_build_object('id', g.id, 'key', g.key, 'label', g.label, 'module', g.module, 'scopable', g.scopable) ORDER BY g.key)
                            FROM role_group rg JOIN perm_group g ON g.id = rg.group_id WHERE rg.role_id = r.id), '[]') AS groups
           FROM role r ORDER BY (r.module IS NOT NULL), r.name`,
      );
      return rows.map((r) => ({ id: r.id, name: r.name, module: r.module, groups: r.groups, userCount: r.user_count }));
    },
    { mutates: false },
  );
}

// ---------------------------------------------------------------- users

export interface NewUser {
  email: string;
  name: string;
  /** Temporary password. The person must replace it at first sign-in. */
  password: string;
  roleIds: string[];
}

export async function createUser(actor: Ctx, input: NewUser): Promise<string> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  if (!EMAIL.test(email)) throw new IdentityError("Enter a valid email address.");
  if (!name) throw new IdentityError("Enter a name.");
  const problem = checkPasswordPolicy(input.password);
  if (problem) throw new IdentityError(problem);

  return asAdmin(
    actor,
    async (tx) => {
      await existingIds(tx, "role", input.roleIds);
      const dup = await tx.query("SELECT 1 FROM app_user WHERE email = $1", [email]);
      if (dup.rowCount) throw new IdentityError("Someone with this email already exists.");
      const r = await tx.query("INSERT INTO app_user (tenant_id, email, name) VALUES ($1,$2,$3) RETURNING id", [actor.tenantId, email, name]);
      const id = r.rows[0].id as string;
      await setPasswordTx(tx, actor.tenantId, id, input.password, true);
      for (const roleId of new Set(input.roleIds)) {
        await tx.query("INSERT INTO user_role (tenant_id, user_id, role_id) VALUES ($1,$2,$3)", [actor.tenantId, id, roleId]);
      }
      await audit(tx, actor, "user.create", "user", id, { email, roles: input.roleIds });
      return id;
    },
    { mutates: true },
  );
}

/**
 * Add a person without choosing a password for them: they get an email with a link, valid three days, to set their own.
 * Nobody (not even the admin) ever knows a password. If mail is not set up the message waits in the outbox (Settings → Outbox).
 */
export async function inviteUser(actor: Ctx, input: { email: string; name: string; roleIds: string[] }): Promise<string> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  if (!EMAIL.test(email)) throw new IdentityError("Enter a valid email address.");
  if (!name) throw new IdentityError("Enter a name.");
  return asAdmin(
    actor,
    async (tx) => {
      await existingIds(tx, "role", input.roleIds);
      const dup = await tx.query("SELECT 1 FROM app_user WHERE email = $1", [email]);
      if (dup.rowCount) throw new IdentityError("Someone with this email already exists.");
      const r = await tx.query("INSERT INTO app_user (tenant_id, email, name) VALUES ($1,$2,$3) RETURNING id", [actor.tenantId, email, name]);
      const id = r.rows[0].id as string;
      await setPasswordTx(tx, actor.tenantId, id, randomBytes(24).toString("base64url"), true);
      for (const roleId of new Set(input.roleIds)) {
        await tx.query("INSERT INTO user_role (tenant_id, user_id, role_id) VALUES ($1,$2,$3)", [actor.tenantId, id, roleId]);
      }
      const link = await issueLinkTx(tx, actor.tenantId, id, INVITE_TTL_MS);
      await queueMail(tx, actor.tenantId, { to: email, ...(await renderMail(tx, "invite", { name, link })) });
      await audit(tx, actor, "user.invite", "user", id, { email, roles: input.roleIds });
      return id;
    },
    { mutates: true },
  );
}

export async function updateUser(actor: Ctx, userId: string, patch: { name?: string; isActive?: boolean }): Promise<void> {
  const name = patch.name?.trim();
  if (patch.name !== undefined && !name) throw new IdentityError("Enter a name.");
  return asAdmin(
    actor,
    async (tx) => {
      const r = await tx.query("UPDATE app_user SET name = COALESCE($2, name), is_active = COALESCE($3, is_active) WHERE id = $1", [
        userId,
        name ?? null,
        patch.isActive ?? null,
      ]);
      if (r.rowCount !== 1) throw new IdentityError("That user no longer exists.");
      if (patch.isActive === false) await tx.query("DELETE FROM session WHERE user_id = $1", [userId]);
      await audit(tx, actor, patch.isActive === undefined ? "user.update" : patch.isActive ? "user.activate" : "user.deactivate", "user", userId);
    },
    { mutates: true },
  );
}

/** Replace the user's roles with exactly this set. A plain role id means company-wide. */
export function setUserRoles(actor: Ctx, userId: string, assignments: RoleAssignment[]): Promise<void> {
  const wanted = assignments.map((a) => (typeof a === "string" ? { roleId: a, scopeId: null } : a));
  return asAdmin(
    actor,
    async (tx) => {
      const u = await tx.query("SELECT 1 FROM app_user WHERE id = $1", [userId]);
      if (!u.rowCount) throw new IdentityError("That user no longer exists.");
      await existingIds(tx, "role", wanted.map((w) => w.roleId));

      const root = (await tx.query("SELECT id FROM outlet WHERE parent_id IS NULL")).rows[0].id as string;
      const seen = new Set<string>();
      const rows: { roleId: string; scopeId: string | null; scopeType: string }[] = [];
      for (const w of wanted) {
        const scopeId = w.scopeId === root ? null : w.scopeId; // the whole company is stored as "no scope"
        let scopeType = "company";
        if (scopeId) {
          const o = await tx.query("SELECT kind, is_active FROM outlet WHERE id = $1", [scopeId]);
          if (!o.rowCount) throw new IdentityError("One of the selected places no longer exists.");
          if (!o.rows[0].is_active) throw new IdentityError("One of the selected places is switched off.");
          scopeType = o.rows[0].kind;
        }
        const key = `${w.roleId}|${scopeId ?? ""}`;
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push({ roleId: w.roleId, scopeId, scopeType });
      }

      await tx.query("DELETE FROM user_role WHERE user_id = $1", [userId]);
      for (const r of rows) {
        await tx.query("INSERT INTO user_role (tenant_id, user_id, role_id, scope_type, scope_id) VALUES ($1,$2,$3,$4,$5)", [
          actor.tenantId,
          userId,
          r.roleId,
          r.scopeType,
          r.scopeId,
        ]);
      }
      await audit(tx, actor, "user.set_roles", "user", userId, { roles: rows.map((r) => ({ roleId: r.roleId, scopeId: r.scopeId })) });
    },
    { mutates: true },
  );
}

export async function resetUserPassword(actor: Ctx, userId: string, temporaryPassword: string): Promise<void> {
  const problem = checkPasswordPolicy(temporaryPassword);
  if (problem) throw new IdentityError(problem);
  return asAdmin(
    actor,
    async (tx) => {
      await setPasswordTx(tx, actor.tenantId, userId, temporaryPassword, true);
      await audit(tx, actor, "user.password_reset", "user", userId);
    },
    { mutates: true },
  );
}

// ---------------------------------------------------------------- roles

export async function createRole(actor: Ctx, input: { name: string; groupIds: string[] }): Promise<string> {
  const name = input.name.trim();
  if (!name) throw new IdentityError("Enter a role name.");
  return asAdmin(
    actor,
    async (tx) => {
      await existingIds(tx, "perm_group", input.groupIds);
      if ((await tx.query("SELECT 1 FROM role WHERE lower(name) = lower($1)", [name])).rowCount) throw new IdentityError("A role with this name already exists.");
      const r = await tx.query("INSERT INTO role (tenant_id, module, name) VALUES ($1, NULL, $2) RETURNING id", [actor.tenantId, name]);
      const id = r.rows[0].id as string;
      for (const g of new Set(input.groupIds)) await tx.query("INSERT INTO role_group (tenant_id, role_id, group_id) VALUES ($1,$2,$3)", [actor.tenantId, id, g]);
      await audit(tx, actor, "role.create", "role", id, { name, groups: input.groupIds });
      return id;
    },
    { mutates: true },
  );
}

async function customRole(tx: Tx, roleId: string): Promise<void> {
  const r = await tx.query("SELECT module FROM role WHERE id = $1", [roleId]);
  if (!r.rowCount) throw new IdentityError("That role no longer exists.");
  if (r.rows[0].module) throw new IdentityError("This role comes with an app and cannot be changed. Create your own role to adjust access.");
}

export async function updateRole(actor: Ctx, roleId: string, patch: { name?: string; groupIds?: string[] }): Promise<void> {
  const name = patch.name?.trim();
  if (patch.name !== undefined && !name) throw new IdentityError("Enter a role name.");
  return asAdmin(
    actor,
    async (tx) => {
      await customRole(tx, roleId);
      if (name) {
        if ((await tx.query("SELECT 1 FROM role WHERE lower(name) = lower($1) AND id <> $2", [name, roleId])).rowCount) throw new IdentityError("A role with this name already exists.");
        await tx.query("UPDATE role SET name = $2 WHERE id = $1", [roleId, name]);
      }
      if (patch.groupIds) {
        await existingIds(tx, "perm_group", patch.groupIds);
        await tx.query("DELETE FROM role_group WHERE role_id = $1", [roleId]);
        for (const g of new Set(patch.groupIds)) await tx.query("INSERT INTO role_group (tenant_id, role_id, group_id) VALUES ($1,$2,$3)", [actor.tenantId, roleId, g]);
      }
      await audit(tx, actor, "role.update", "role", roleId, { name, groups: patch.groupIds });
    },
    { mutates: true },
  );
}

export function deleteRole(actor: Ctx, roleId: string): Promise<void> {
  return asAdmin(
    actor,
    async (tx) => {
      await customRole(tx, roleId);
      await tx.query("DELETE FROM role WHERE id = $1", [roleId]); // user and group links cascade
      await audit(tx, actor, "role.delete", "role", roleId);
    },
    { mutates: true },
  );
}

// ---------------------------------------------------------------- audit trail

export interface AuditRow {
  id: number;
  at: Date;
  actor: string | null;
  action: string;
  entity: string | null;
  entityId: string | null;
  detail: unknown;
}

/** Newest first. The audit trail is append-only; this only reads it. */
export function listAudit(actor: Ctx, limit = 200): Promise<AuditRow[]> {
  return asAdmin(
    actor,
    async (tx) => {
      const { rows } = await tx.query(
        `SELECT a.id, a.at, u.name AS actor, a.action, a.entity, a.entity_id, a.detail
           FROM audit_log a LEFT JOIN app_user u ON u.id = a.actor_id
          ORDER BY a.id DESC LIMIT $1`,
        [Math.min(Math.max(limit, 1), 1000)],
      );
      return rows.map((r) => ({ id: Number(r.id), at: r.at, actor: r.actor, action: r.action, entity: r.entity, entityId: r.entity_id, detail: r.detail }));
    },
    { mutates: false },
  );
}
