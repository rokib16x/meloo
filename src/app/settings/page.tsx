import Link from "next/link";
import { requireGroup } from "@/platform/auth/next";

export const dynamic = "force-dynamic";

const ITEMS = [
  { href: "/settings/users", title: "Users", text: "Add people, give them roles, turn accounts off, reset passwords." },
  { href: "/settings/roles", title: "Roles", text: "Decide what each kind of person can open and do." },
  { href: "/settings/audit", title: "Activity log", text: "Who changed what, and when." },
];

export default async function Settings() {
  await requireGroup("base.security_admin");
  return (
    <main>
      <h1>Settings</h1>
      <div className="grid" style={{ marginTop: 24 }}>
        {ITEMS.map((i) => (
          <Link key={i.href} href={i.href} className="card" style={{ textDecoration: "none", color: "inherit" }}>
            <h3>{i.title}</h3>
            <p className="muted">{i.text}</p>
          </Link>
        ))}
      </div>
    </main>
  );
}
