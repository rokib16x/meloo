import Link from "next/link";
import { getT } from "@/i18n/server";
import { requireAnyGroup, userHasGroup } from "@/platform/auth/next";

export const dynamic = "force-dynamic";

const ITEMS = [
  { href: "/settings/users", title: "Users", text: "Add people, give them roles, turn accounts off, reset passwords.", group: "base.security_admin" },
  { href: "/settings/roles", title: "Roles", text: "Decide what each kind of person can open and do.", group: "base.security_admin" },
  { href: "/settings/outlets", title: "Outlets and regions", text: "Set up your branches and group them into regions.", group: "base.org_admin" },
  { href: "/settings/policy", title: "Sign-in policy", text: "Set how strong passwords must be and sign people out when they have been idle.", group: "base.security_admin" },
  { href: "/settings/audit", title: "Activity log", text: "Who changed what, and when.", group: "base.security_admin" },
  { href: "/settings/field-rules", title: "Who sees which fields", text: "Hide a field like cost from most people, or make it read-only.", group: "base.security_admin" },
  { href: "/settings/automation", title: "Automation rules", text: "Plan an activity or leave a note automatically when a record is created or changed.", group: "base.security_admin" },
  { href: "/settings/fields", title: "Extra details", text: "Add your own fields to contacts, products, orders and more.", group: "base.security_admin" },
  { href: "/settings/jobs", title: "Background jobs", text: "What runs behind the scenes, and anything that failed.", group: "base.security_admin" },
  { href: "/settings/api", title: "API and webhooks", text: "Let your own software read Meloo, and get told when things happen.", group: "base.security_admin" },
  { href: "/settings/mail", title: "Wording of emails", text: "Change the words of reset, invitation and reminder emails.", group: "base.security_admin" },
  { href: "/settings/outbox", title: "Outbox", text: "Email Meloo has queued, such as password reset links.", group: "base.security_admin" },
];

export default async function Settings() {
  const s = await requireAnyGroup(["base.security_admin", "base.org_admin"]);
  const t = await getT();
  const items = [];
  for (const i of ITEMS) if (await userHasGroup(s, i.group)) items.push(i);
  return (
    <main>
      <h1>{t("Settings")}</h1>
      <div className="grid" style={{ marginTop: 24 }}>
        {items.map((i) => (
          <Link key={i.href} href={i.href} className="card" style={{ textDecoration: "none", color: "inherit" }}>
            <h3>{t(i.title)}</h3>
            <p className="muted">{t(i.text)}</p>
          </Link>
        ))}
      </div>
    </main>
  );
}
