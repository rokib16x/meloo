import Link from "next/link";
import { getT } from "@/i18n/server";
import { BUNDLES, getBundle } from "@/bundles";
import { appliedBundles, planBundle } from "@/bundles/apply";
import { requireSession, userHasGroup } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { AppIcon } from "../../ui/icons";
import { applyBundleAction } from "./actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function Bundles({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  if (!(await userHasGroup(s, "base.apps_admin"))) {
    return <main><ControlPanel crumbs={[{ label: t("Set up your business") }]} /><p className="badge bad msg">{t("You don't have permission to manage apps. Ask an administrator for the “Manage apps” permission.")}</p></main>;
  }
  const plans = new Map(await Promise.all(BUNDLES.map(async (b) => [b.id, await planBundle(s.tenantId, b.id)] as const)));
  const applied = new Map((await appliedBundles(s.tenantId)).map((a) => [a.bundle, a]));
  const done = sp.done ? getBundle(sp.done) : undefined;
  return (
    <main>
      <h1>{t("Set up your business")}</h1>
      <p className="lead">{t("Pick the kind of business you run. Meloo switches on the right apps, gives you the roles to use them, and can fill in sample data so you can try everything straight away. You can change anything later in Apps.")}</p>
      {done && (
        <section className="card" style={{ borderTop: "4px solid var(--ok)", marginBottom: 16 }}>
          <h3>{t("{label} is ready", { label: t(done.label) })}</h3>
          <ol>{done.nextSteps.map((n) => <li key={n}>{t(n)}</li>)}</ol>
          <p><Link className="btn" href="/">{t("Open my apps")}</Link></p>
        </section>
      )}
      <div className="grid bundles">
        {BUNDLES.map((b) => {
          const p = plans.get(b.id)!;
          const a = applied.get(b.id);
          return (
            <section className="card bundle" key={b.id}>
              <div className="bundle-head"><AppIcon name={b.icon} size={48} /><div><h3>{t(b.label)}</h3><p className="muted">{t(b.tagline)}</p></div></div>
              <p>{t(b.description)}</p>
              <p className="muted"><strong>{t("Apps:")}</strong> {p.apps.map((x) => t(x)).join(", ")}</p>
              {p.conflicts.length > 0 ? <p className="badge bad msg">{p.conflicts.join(" ")}</p> : (
                <Form action={applyBundleAction} submit={a ? t("Apply again") : t("Set up this business")}>
                  <input type="hidden" name="bundle" value={b.id} />
                  {b.demo && !a?.with_demo && <label className="checks"><span><input type="checkbox" name="demo" defaultChecked /> {t("Add sample data")}</span></label>}
                  {a && <p className="muted"><span className="badge ok">{t("set up")}</span> {a.with_demo ? t("With sample data.") : t("Without sample data.")} {p.install.length > 0 ? t("Switches on {n} more app(s).", { n: p.install.length }) : t("Nothing new to switch on.")}</p>}
                </Form>
              )}
            </section>
          );
        })}
      </div>
    </main>
  );
}
