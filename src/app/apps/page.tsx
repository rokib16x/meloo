import { catalogue } from "@modules/index";
import { withTenant } from "@/platform/db/tx";
import { getStates } from "@/platform/modules/installer";
import { findTenantId } from "@/platform/tenants";

export const dynamic = "force-dynamic";

const LABEL = { installed: "Installed", disabled: "Disabled", available: "Available" } as const;
const TONE = { installed: "ok", disabled: "warn", available: "info" } as const;

/** Read-only for now: installing from the browser needs sign-in and the base.apps_admin check (next step). */
export default async function AppsPage() {
  const slug = process.env.MELOO_DEV_TENANT ?? "demo";
  const tenantId = await findTenantId(slug);
  const states = tenantId ? await withTenant(tenantId, getStates) : new Map();

  const cards = catalogue.order.map((name) => {
    const m = catalogue.get(name)!;
    const state = (states.get(name) ?? "available") as keyof typeof LABEL;
    return { m, state };
  });

  return (
    <main>
      <h1>Apps</h1>
      <p className="lead">
        Everything in this build. Tenant: <strong>{tenantId ? slug : `${slug} (not created)`}</strong>.
      </p>
      {!tenantId && (
        <p className="note">
          Create the demo tenant first: <code>npm run meloo -- tenant create &quot;Demo Co&quot; demo</code>
        </p>
      )}
      <div className="grid" style={{ marginTop: 24 }}>
        {cards.map(({ m, state }) => (
          <section className="card" key={m.name}>
            <h3>{m.label}</h3>
            <p className="muted">
              {m.category}
              {m.application ? " · App" : ""} · v{m.version}
            </p>
            <p>
              <span className={`badge ${TONE[state]}`}>{m.protected ? "Core" : LABEL[state]}</span>
            </p>
            {(m.depends?.length ?? 0) > 0 && <p className="muted">Needs: {m.depends!.join(", ")}</p>}
            {(m.autoInstallWith?.length ?? 0) > 0 && <p className="muted">Auto-installs with: {m.autoInstallWith!.join(" + ")}</p>}
          </section>
        ))}
      </div>
    </main>
  );
}
