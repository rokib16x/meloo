import Link from "next/link";
import { redirect } from "next/navigation";
import { currentSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { visibleMenus } from "@/platform/security/authorize";

export const dynamic = "force-dynamic";

// Pages that exist so far; other menu entries are shown but not linked until their modules ship screens.
const BUILT = new Set(["/apps", "/settings", "/contacts", "/catalog/products", "/inventory", "/purchase", "/sales", "/accounting", "/billing", "/imports", "/coldstorage", "/fleet"]);

export default async function Home() {
  const session = await currentSession();
  if (!session) {
    return (
      <main>
        <h1>Everything connects.</h1>
        <p className="lead">
          Meloo is one simple system for shops, kitchens, pharmacies, warehouses and studios. Switch on the features you
          need; leave the rest off.
        </p>
        <p>
          <Link className="btn" href="/login">
            Sign in
          </Link>
        </p>
      </main>
    );
  }

  if (session.mustChangePassword) redirect("/account/password");
  const menus = await withTenant(session.tenantId, (tx) => visibleMenus(tx, session));
  return (
    <main>
      <h1>Hello, {session.name}.</h1>
      <p className="lead">Here is what you can open.</p>
      {menus.length === 0 ? (
        <p className="note">You don&apos;t have access to any apps yet. Ask an administrator to give you a role.</p>
      ) : (
        <div className="grid" style={{ marginTop: 16 }}>
          {menus.map((m) => (
            <section className="card" key={m.key}>
              <h3>{m.route && BUILT.has(m.route) ? <Link href={m.route}>{m.label}</Link> : m.label}</h3>
              {!(m.route && BUILT.has(m.route)) && <p className="muted">Screens for this app are coming soon.</p>}
            </section>
          ))}
        </div>
      )}
    </main>
  );
}
