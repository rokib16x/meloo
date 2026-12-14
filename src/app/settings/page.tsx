import { catalogue } from "@modules/index";
import { requireAnyGroup, userHasGroup } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { visibleMenus } from "@/platform/security/authorize";
import { listRoles, listUsers } from "@/platform/identity/admin";
import { listOutlets } from "@/platform/org/outlets";
import { LOCALES } from "@/i18n";
import { getT } from "@/i18n/server";
import { APP_NAV } from "../ui/nav";
import { AddDialog } from "@/app/ui/kit/dialogs";
import { Form } from "../ui/form";
import { inviteUserAction } from "./actions";
import { SettingsShell, type SettingBlock, type SettingGroup } from "./settings-shell";

export const dynamic = "force-dynamic";

const CONFIG_LABEL = /setup|configur|settings/i;

/** Settings, ERP style: General Settings first, then one area per app that has anything to set up, built from each app's own Configuration menu. */
export default async function Settings() {
  const s = await requireAnyGroup(["base.security_admin", "base.org_admin"]);
  const t = await getT();
  const sec = await userHasGroup(s, "base.security_admin");
  const org = await userHasGroup(s, "base.org_admin");
  const actor = { tenantId: s.tenantId, userId: s.userId };
  const [users, roles, outlets] = await Promise.all([
    sec ? listUsers(actor).catch(() => []) : Promise.resolve([]),
    sec ? listRoles(actor).catch(() => []) : Promise.resolve([]),
    listOutlets(actor).catch(() => []),
  ]);
  const menus = await withTenant(s.tenantId, (tx) => visibleMenus(tx, s));
  const company = outlets.find((o) => o.depth === 0);
  const places = outlets.filter((o) => o.depth > 0).length;
  const active = users.filter((u) => u.isActive).length;
  const L = (label: string, href: string) => ({ label: t(label), href });
  const B = (b: SettingBlock): SettingBlock => b;

  const general: SettingGroup = { id: "general", label: t("General Settings"), icon: "settings", sections: [] };
  if (sec) {
    general.sections.push({
      id: "users", title: t("Users"), blocks: [
        B({ key: "invite", title: t("Invite new users"), text: t("They get an email with a link to choose their password."),
          action: (
            <AddDialog title={t("Invite by email")} trigger={t("Invite")} where="inline">
              <Form action={inviteUserAction} submit={t("Send invitation")}>
                <label>{t("Name")}<input name="name" required autoComplete="off" /></label>
                <label>{t("Email")}<input name="email" type="email" required autoComplete="off" /></label>
              </Form>
            </AddDialog>
          ) }),
        B({ key: "users", title: active === 1 ? t("1 active user") : t("{n} active users", { n: active }), links: [L("Manage users", "/settings/users")] }),
        B({ key: "roles", title: roles.length === 1 ? t("1 role") : t("{n} roles", { n: roles.length }), text: t("Decide what each kind of person can open and do."), links: [L("Manage roles", "/settings/roles")] }),
      ],
    });
  }
  general.sections.push({
    id: "languages", title: t("Languages and appearance"), blocks: [
      B({ key: "lang", title: LOCALES.length === 1 ? t("1 language") : t("{n} languages", { n: LOCALES.length }), text: LOCALES.map((l) => l.label).join(", "), links: [L("Language, font, text size and theme", "/settings/appearance")] }),
    ],
  });
  if (sec || org) {
    general.sections.push({
      id: "companies", title: t("Company"), blocks: [
        B({ key: "company", title: company?.name ?? t("Your company"), text: places > 0 ? (places === 1 ? t("1 outlet or region") : t("{n} outlets and regions", { n: places })) : t("No outlets yet."), links: [L("Manage outlets and regions", "/settings/outlets")] }),
      ],
    });
  }
  if (sec) {
    general.sections.push(
      { id: "emails", title: t("Emails"), blocks: [
        B({ key: "mail", title: t("Wording of emails"), text: t("Change the words of reset, invitation and reminder emails."), links: [L("Edit the wording", "/settings/mail")] }),
        B({ key: "outbox", title: t("Outbox"), text: t("Email Meloo has queued, such as password reset links."), links: [L("Open the outbox", "/settings/outbox")] }),
      ] },
      { id: "permissions", title: t("Permissions"), blocks: [
        B({ key: "policy", title: t("Sign-in policy"), text: t("Set how strong passwords must be and sign people out when they have been idle."), links: [L("Set the policy", "/settings/policy")] }),
        B({ key: "fields", title: t("Who sees which fields"), text: t("Hide a field like cost from most people, or make it read-only."), links: [L("Field access", "/settings/field-rules")] }),
        B({ key: "audit", title: t("Activity log"), text: t("Who changed what, and when."), links: [L("Open the log", "/settings/audit")] }),
      ] },
      { id: "integrations", title: t("Integrations"), blocks: [
        B({ key: "api", title: t("API and webhooks"), text: t("Let your own software read Meloo, and get told when things happen."), links: [L("Manage API access", "/settings/api")] }),
      ] },
      { id: "dev", title: t("Developer tools"), blocks: [
        B({ key: "auto", title: t("Automation rules"), text: t("Plan an activity or leave a note automatically when a record is created or changed."), links: [L("Automation rules", "/settings/automation")] }),
        B({ key: "extra", title: t("Extra details"), text: t("Add your own fields to contacts, products, orders and more."), links: [L("Extra details", "/settings/fields")] }),
        B({ key: "jobs", title: t("Background jobs"), text: t("What runs behind the scenes, and anything that failed."), links: [L("Background jobs", "/settings/jobs")] }),
      ] },
    );
  }
  const installed = menus.filter((m) => m.route && APP_NAV[m.route] && m.route !== "/settings" && m.route !== "/apps");
  general.sections.push({
    id: "about", title: t("About"), blocks: [
      B({ key: "about", title: "Meloo", text: installed.length === 1 ? t("1 app is installed.") : t("{n} apps are installed.", { n: installed.length }), links: [L("Apps", "/apps")] }),
    ],
  });

  // One area per app, made from the links in its Configuration menu.
  const apps: SettingGroup[] = [];
  for (const m of installed) {
    const nav = APP_NAV[m.route!]!;
    const sections: SettingGroup["sections"] = [];
    const take = (heading: string | undefined, items: { label: string; href: string }[], idx: number) => {
      if (!items.length) return;
      sections.push({ id: `${m.key}-${idx}`, title: heading ? t(heading) : t("{app} setup", { app: t(m.label) }), blocks: items.map((i, j) => B({ key: `${m.key}-${idx}-${j}`, title: t(i.label), links: [{ label: t("Open"), href: i.href }] })) });
    };
    if (nav.menus) {
      nav.menus.forEach((menu, i) => {
        if (!CONFIG_LABEL.test(menu.label)) return;
        if (menu.href) take(undefined, [{ label: menu.label, href: menu.href }], i);
        else (menu.groups ?? []).forEach((g, gi) => take(g.heading, g.items, i * 10 + gi));
      });
    } else {
      take(undefined, nav.sections.filter((x) => CONFIG_LABEL.test(x.label)), 0);
    }
    if (sections.length) apps.push({ id: m.key.replace(/\W/g, "-"), label: t(m.label), icon: nav.icon, sections });
  }
  return (
    <main>
      <SettingsShell groups={[general, ...apps]} />
    </main>
  );
}
