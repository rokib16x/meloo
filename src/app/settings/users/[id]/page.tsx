import Link from "next/link";
import { notFound } from "next/navigation";
import { requireGroup } from "@/platform/auth/next";
import { listRoles, listUsers } from "@/platform/identity/admin";
import { listOutlets } from "@/platform/org/outlets";
import { getStates } from "@/platform/modules/installer";
import { Form } from "../../../ui/form";
import { Avatar } from "../../../ui/avatar";
import { ControlPanel } from "@/app/ui/kit/control-panel";
import { RowMenu } from "@/app/ui/kit/dialogs";
import { resetPasswordAction, resetTwoFactorAction, saveUserAction } from "../../actions";
import { AccessMatrix, type MatrixSection } from "../../access-matrix";
import { catalogue } from "@modules/index";
import { UserShell } from "../user-shell";
import { getT } from "@/i18n/server";
import { withTenant } from "@/platform/db/tx";

export const dynamic = "force-dynamic";

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = await getT();
  const s = await requireGroup("base.security_admin");
  const actor = { tenantId: s.tenantId, userId: s.userId };
  const [users, roles, outlets] = await Promise.all([listUsers(actor), listRoles(actor), listOutlets(actor)]);
  const user = users.find((u) => u.id === id);
  if (!user) notFound();
  const places = outlets.filter((o) => (o.isActive || user.roles.some((r) => r.scopeId === o.id)) && o.kind !== "company");
  // A role can be held in several places; the form edits the first and carries the rest through unchanged.
  const held: Record<string, string | null> = {};
  const extras: { roleId: string; scopeId: string | null; label: string }[] = [];
  for (const r of user.roles) { if (!(r.id in held)) held[r.id] = r.scopeId; else extras.push({ roleId: r.id, scopeId: r.scopeId, label: r.scopeName ?? "" }); }
  const state = !user.isActive ? "inactive" : user.mustChangePassword ? "invited" : "confirmed";
  const steps = [["invited", t("Invited")], ["confirmed", t("Confirmed")], ["inactive", t("Inactive")]] as const;
  const at = users.findIndex((u) => u.id === id);
  // Is the People app installed, and does this person already have an employee record?
  const hr = await withTenant(s.tenantId, async (tx) => {
    if ((await getStates(tx)).get("hr") !== "installed") return null;
    return (await tx.query("SELECT id FROM hr_employee WHERE user_id = $1", [id])).rows[0]?.id as string | undefined;
  });

  // Roles grouped by the app that ships them (its own order: reader, then user, then manager), and the apps grouped by area.
  const sections = new Map<string, MatrixSection>();
  const rank = (module: string, name: string) => { const i = (catalogue.get(module)?.roles ?? []).findIndex((x) => x.name === name); return i < 0 ? 99 : i; };
  const byModule = new Map<string, typeof roles>();
  for (const r of roles) { const k = r.module ?? `custom:${r.id}`; byModule.set(k, [...(byModule.get(k) ?? []), r]); }
  const toRole = (r: (typeof roles)[number]) => ({ id: r.id, name: r.name, scopable: r.groups.some((g) => g.scopable) });
  for (const [k, rs] of byModule) {
    const mod = k.startsWith("custom:") ? null : catalogue.get(k);
    const title = !mod ? t("Custom roles") : mod.category === "Platform" ? t("Administration") : t(mod.category);
    const sec = sections.get(title) ?? { title, apps: [] };
    const sorted = rs.slice().sort((a, b) => rank(k, a.name) - rank(k, b.name) || a.name.localeCompare(b.name));
    sec.apps.push({ key: k, label: k === "base" ? t("Administrator") : mod ? t(mod.label) : t(rs[0]!.name), roles: sorted.map(toRole) });
    sections.set(title, sec);
  }
  const ORDER = [t("Administration"), t("Sales"), t("Services"), t("Operations"), t("Finance"), t("People"), t("Marketing"), t("Productivity"), t("Control"), t("Industry packs"), t("Custom roles")];
  const matrix = [...sections.values()].sort((a, b) => (ORDER.indexOf(a.title) + 100) % 100 - (ORDER.indexOf(b.title) + 100) % 100).map((sc) => ({ ...sc, apps: sc.apps.sort((x, y) => x.label.localeCompare(y.label)) }));

  const header = (
    <>
      <div className="profile-photo"><div className="user-avatar"><Avatar name={user.name} size={132} /></div></div>
      <div className="profile-main">
        <input className="profile-name" name="name" required defaultValue={user.name} aria-label={t("Name")} />
        <div className="profile-contacts">
          <p className="user-line">✉ {user.email}</p>
          <label className="user-active"><input type="checkbox" name="active" value="yes" defaultChecked={user.isActive} /> {t("Can sign in")}</label>
        </div>
        <input type="hidden" name="id" value={user.id} />
      </div>
    </>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Users"), href: "/settings/users" }, { label: user.name }]}
        record={{ index: at + 1, total: users.length, prev: at > 0 ? `/settings/users/${users[at - 1]!.id}` : undefined, next: at < users.length - 1 ? `/settings/users/${users[at + 1]!.id}` : undefined }}>
        <div className="rec-head no-print"><div className="toolbar">
          {hr === undefined && <Link className="btn ghost" href={`/hr/employees/new?user=${user.id}&name=${encodeURIComponent(user.name)}&email=${encodeURIComponent(user.email)}`}>{t("Create employee")}</Link>}
          {typeof hr === "string" && <Link className="btn ghost" href={`/hr/employees/${hr}`}>{t("Open employee")}</Link>}
        </div>
          <ol className="statusbar" aria-label={t("Status")}>{steps.map(([k, label]) => <li key={k} className={k === state ? "now" : ""}>{label}</li>)}</ol>
        </div>
      </ControlPanel>
      <UserShell action={saveUserAction} canSave submit={t("Save")} header={header} tabs={[{ key: "access", label: t("Access rights") }, { key: "security", label: t("Security") }]}
        after={
          <section data-panel="security" className="panel">
            <div className="panel-cols">
              <div>
                <h3 className="panel-h">{t("Reset password")}</h3>
                <Form action={resetPasswordAction} submit={t("Reset password")}>
                  <input type="hidden" name="id" value={user.id} />
                  <label>{t("New temporary password")}<input name="password" type="password" minLength={10} required autoComplete="new-password" /></label>
                  <span className="muted">{t("They are signed out everywhere and must choose their own password at next sign-in.")}</span>
                </Form>
              </div>
              <div>
                <h3 className="panel-h">{t("Two-factor sign-in")}</h3>
                <p className="muted">{t("Use this if they lost their phone and their recovery codes. It is recorded in the activity log, and they are signed out.")}</p>
                <RowMenu><Form action={resetTwoFactorAction} submit={t("Remove two-factor")} className="danger" tone="ghost" confirm={t("Remove two-factor sign-in for this person?")}><input type="hidden" name="id" value={user.id} /></Form></RowMenu>
                {user.locked && <p><span className="badge warn">{t("Locked")}</span> <span className="muted">{t("Too many wrong passwords. It clears by itself after a while.")}</span></p>}
              </div>
            </div>
          </section>
        }
      >
        <section data-panel="access" className="panel">
          <AccessMatrix sections={matrix} held={held} extras={extras} places={places.map((o) => ({ id: o.id, name: o.name, depth: o.depth }))} />
        </section>
      </UserShell>
    </main>
  );
}
