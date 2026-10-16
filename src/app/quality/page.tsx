import { listChecks, qualityStats } from "@modules/quality/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { Form } from "../ui/form";
import { ControlPanel } from "../ui/kit/control-panel";
import { KpiStrip } from "../ui/kit/dashboard";
import { when } from "../ui/time";
import { acceptFailedAction, performCheckAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function QualityPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const show = sp.show === "all" ? "all" : "open";
  const [stats, list, canDo, canAccept] = await orNotFound(Promise.all([qualityStats(s), listChecks(s, { blocking: show === "open", pageSize: 100 }), userCan(s, "quality.check", "write"), userCan(s, "quality.check", "accept")]));
  return (
    <main style={{ maxWidth: 980 }}>
      <ControlPanel crumbs={[{ label: t("Quality") }]} />
      <KpiStrip items={[
        { label: t("To do"), value: String(stats.todo), href: "/quality", tone: stats.todo ? "warn" : undefined },
        { label: t("Failed, not accepted"), value: String(stats.failed), href: "/quality", tone: stats.failed ? "bad" : undefined },
        { label: t("Pass rate (30 days)"), value: stats.passRate ? `${stats.passRate}%` : "—" },
        { label: t("Checked (30 days)"), value: String(stats.passedLast30 + stats.failedLast30), href: "/quality?show=all" },
      ]} />
      <nav className="toolbar"><a className={`btn ${show === "open" ? "" : "ghost"}`} href="/quality">{t("Waiting")}</a><a className={`btn ${show === "all" ? "" : "ghost"}`} href="/quality?show=all">{t("All checks")}</a></nav>
      {list.rows.map((c) => (
        <div className="card" key={c.id} style={{ marginBottom: 12 }}>
          <p><strong>{c.point_name}</strong> · {c.product_name} · <span className="muted">{c.ref_label ?? c.ref_type}</span> <span className={`badge ${c.state === "pass" ? "ok" : c.state === "fail" ? (c.accepted ? "warn" : "bad") : ""}`}>{c.state === "todo" ? t("To do") : c.state === "pass" ? t("Passed") : c.accepted ? t("Failed, accepted") : t("Failed")}</span></p>
          {c.instructions && <p className="muted">{c.instructions}</p>}
          {c.kind === "measure" && <p className="muted">{t("Allowed: {min} to {max} {unit}", { min: c.norm_min ?? "…", max: c.norm_max ?? "…", unit: c.unit ?? "" })}{c.measured !== null ? ` · ${t("Reading")}: ${c.measured}` : ""}</p>}
          {c.note && <p>{c.note}</p>}
          {c.checker && c.checked_at && <p className="muted">{c.checker} · {when(c.checked_at)}</p>}
          {canDo && (c.state === "todo" || c.state === "fail") && (
            <Form action={performCheckAction} submit={c.state === "todo" ? t("Record") : t("Check again")} className="inline-row">
              <input type="hidden" name="id" value={c.id} />
              {c.kind === "measure" ? <input name="measured" inputMode="decimal" placeholder={t("Reading")} required /> : <select name="result" defaultValue="pass"><option value="pass">{t("Pass")}</option><option value="fail">{t("Fail")}</option></select>}
              <input name="note" placeholder={t("Note (needed for a failure)")} />
            </Form>
          )}
          {canAccept && c.state === "fail" && !c.accepted && (
            <Form action={acceptFailedAction} submit={t("Accept the goods anyway")} className="inline-row"><input type="hidden" name="id" value={c.id} /><input name="note" placeholder={t("Why")} required /></Form>
          )}
        </div>
      ))}
      {list.rows.length === 0 && <p className="muted">{t("Nothing waiting.")}</p>}
    </main>
  );
}
