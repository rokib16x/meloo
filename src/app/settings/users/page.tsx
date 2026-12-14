import Link from "next/link";
import { requireGroup } from "@/platform/auth/next";
import { listRoles, listUsers } from "@/platform/identity/admin";
import { Form } from "../../ui/form";
import { Avatar } from "../../ui/avatar";
import { createUserAction, inviteUserAction } from "../actions";
import { getT } from "@/i18n/server";
import { AddDialog } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

type Status = "confirmed" | "invited" | "inactive" | "locked";

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; view?: string }> }) {
  const sp = await searchParams;
  const t = await getT();
  const s = await requireGroup("base.security_admin");
  const actor = { tenantId: s.tenantId, userId: s.userId };
  const [users, roles] = await Promise.all([listUsers(actor), listRoles(actor)]);
  const statusOf = (u: (typeof users)[number]): Status => (!u.isActive ? "inactive" : u.locked ? "locked" : u.mustChangePassword ? "invited" : "confirmed");
  const LABEL: Record<Status, string> = { confirmed: t("Confirmed"), invited: t("Invited"), inactive: t("Inactive"), locked: t("Locked") };
  const TONE: Record<Status, string> = { confirmed: "ok", invited: "info", inactive: "bad", locked: "warn" };
  const q = (sp.q ?? "").trim().toLowerCase();
  const want = (["confirmed", "invited", "inactive", "locked"] as const).find((x) => x === sp.status);
  const list = sp.view === "cards" ? "cards" : "list";
  const shown = users.filter((u) => (!want || statusOf(u) === want) && (!q || `${u.name} ${u.email} ${u.roles.map((r) => t(r.name)).join(" ")}`.toLowerCase().includes(q)));
  const count = (st: Status) => users.filter((u) => statusOf(u) === st).length;
  const link = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: sp.q, status: sp.status, view: sp.view, ...patch })) if (v) p.set(k, v);
    return p.toString() ? `/settings/users?${p}` : "/settings/users";
  };
  const chips = (u: (typeof users)[number]) => {
    const names = [...new Set(u.roles.map((r) => t(r.name)))];
    if (names.length === 0) return <span className="muted">{t("No access")}</span>;
    return <span className="chips">{names.slice(0, 3).map((n) => <span className="chip" key={n}>{n}</span>)}{names.length > 3 && <span className="chip">+{names.length - 3}</span>}</span>;
  };

  return (
    <main>
      <div className="cpanel">
        <div className="cp-left">
          <nav className="cp-crumbs stack"><span className="cp-parents"><Link href="/settings">{t("Settings")}</Link></span><h1>{t("Users")}</h1></nav>
          <div className="cp-actions"><span id="cp-new" className="cp-new" /></div>
        </div>
        <div className="cp-mid">
          <form action="/settings/users" className="sbar-field" role="search">
            {sp.status && <input type="hidden" name="status" value={sp.status} />}
            {sp.view && <input type="hidden" name="view" value={sp.view} />}
            {want && <span className="chip">{LABEL[want]}<Link href={link({ status: undefined })} aria-label={t("Remove")}>×</Link></span>}
            <input name="q" defaultValue={sp.q ?? ""} placeholder={t("Search people, emails and roles")} aria-label={t("Search")} />
          </form>
        </div>
        <div className="cp-right">
          <span className="pager"><span>{t("{n} users", { n: shown.length })}</span></span>
          <span className="views">
            <Link href={link({ view: undefined })} className={list === "list" ? "on" : ""} aria-label={t("List")} title={t("List")}><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M3 5h14M3 10h14M3 15h14" /></svg></Link>
            <Link href={link({ view: "cards" })} className={list === "cards" ? "on" : ""} aria-label={t("Cards")} title={t("Cards")}><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M3 4h6v5H3zM11 4h6v5h-6zM3 11h6v5H3zM11 11h6v5h-6z" /></svg></Link>
          </span>
        </div>
      </div>
      <div className="toolbar">
        <Link href={link({ status: undefined })} className={`chip${want ? "" : " on"}`}>{t("All")} {users.length}</Link>
        {(["confirmed", "invited", "inactive", "locked"] as const).filter((st) => count(st) > 0 || want === st).map((st) => <Link key={st} href={link({ status: st })} className={`chip${want === st ? " on" : ""}`}>{LABEL[st]} {count(st)}</Link>)}
      </div>
      {shown.length === 0 ? <p className="muted">{t("No users match.")}</p> : list === "cards" ? (
        <div className="people">
          {shown.map((u) => (
            <Link key={u.id} href={`/settings/users/${u.id}`} className="pcard">
              <div className="pcard-pic"><Avatar name={u.name} fill /></div>
              <div className="pcard-body">
                <h3><span>{u.name}</span></h3>
                <p className="muted">{u.email}</p>
                <div className="pcard-tags">{chips(u)}</div>
                <div className="pcard-foot"><span className={`pill ${TONE[statusOf(u)] === "ok" ? "ok" : ""}`}>{LABEL[statusOf(u)]}</span></div>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="scroll">
          <table className="data people-table">
            <thead><tr><th>{t("Name")}</th><th>{t("Login")}</th><th>{t("Roles")}</th><th>{t("Status")}</th></tr></thead>
            <tbody>
              {shown.map((u) => (
                <tr key={u.id}>
                  <td><Link href={`/settings/users/${u.id}`} className="app-row"><Avatar name={u.name} size={28} /><span>{u.name}</span></Link></td>
                  <td>{u.email}</td>
                  <td>{chips(u)}</td>
                  <td><span className={`badge ${TONE[statusOf(u)]}`}>{LABEL[statusOf(u)]}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <AddDialog title={t("Invite by email")} trigger={t("Invite by email")} where="top">
        <Form action={inviteUserAction} submit={t("Send invitation")}>
          <label>
            {t("Name")}
            <input name="name" required autoComplete="off" />
          </label>
          <label>
            {t("Email")}
            <input name="email" type="email" required autoComplete="off" />
            <span className="muted">{t("They get a link to choose their own password. Nobody else ever sees it.")}</span>
          </label>
          <fieldset>
            <legend>{t("Roles")}</legend>
            <div className="checks">
              {roles.map((r) => (
                <label key={r.id}>
                  <input type="checkbox" name="roleIds" value={r.id} /> {t(r.name)}
                </label>
              ))}
            </div>
          </fieldset>
        </Form>
      </AddDialog>

      <AddDialog title={t("Add a user with a temporary password")} trigger={t("New user")} where="top">
        <Form action={createUserAction} submit={t("Add user")}>
          <label>
            {t("Name")}
            <input name="name" required autoComplete="off" />
          </label>
          <label>
            {t("Email")}
            <input name="email" type="email" required autoComplete="off" />
          </label>
          <label>
            {t("Temporary password")}
            <input name="password" type="password" minLength={10} required autoComplete="new-password" />
            <span className="muted">{t("At least 10 characters. They will be asked to choose their own at first sign-in.")}</span>
          </label>
          <fieldset>
            <legend>{t("Roles")}</legend>
            <div className="checks">
              {roles.map((r) => (
                <label key={r.id}>
                  <input type="checkbox" name="roleIds" value={r.id} /> {t(r.name)}
                </label>
              ))}
            </div>
          </fieldset>
        </Form>
      </AddDialog>
    </main>
  );
}
