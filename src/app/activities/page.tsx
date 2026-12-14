import Link from "next/link";
import { catalogue } from "@modules/index";
import { myActivities } from "@/platform/records/chatter";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { completeActivityAction } from "../ui/kit/chatter-actions";
import { recordHref } from "../ui/record-links";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

type Sp = { show?: string; when?: string; entity?: string; q?: string };

export default async function ActivitiesPage({ searchParams }: { searchParams: Promise<Sp> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const scope = sp.show === "planned" ? "planned" : "mine";
  const all = await myActivities(s, catalogue, scope);
  const kind: Record<string, string> = { todo: t("To-do"), call: t("Call"), email: t("Email"), meeting: t("Meeting"), upload: t("Upload a document") };
  const today = new Date().toISOString().slice(0, 10);
  const days = (due: string) => Math.round((Date.parse(due) - Date.parse(today)) / 86400000);
  const when = (["late", "today", "later"] as const).find((w) => w === sp.when);
  const q = (sp.q ?? "").trim().toLowerCase();
  const rows = all.filter((r) => {
    if (when === "late" && !r.late) return false;
    if (when === "today" && (r.late || r.due_on !== today)) return false;
    if (when === "later" && (r.late || r.due_on <= today)) return false;
    if (sp.entity && r.entity !== sp.entity) return false;
    if (q && !`${r.summary} ${r.record_label ?? ""} ${r.assignee ?? ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const link = (patch: Partial<Sp>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...patch })) if (v) p.set(k, v);
    const qs = p.toString();
    return qs ? `/activities?${qs}` : "/activities";
  };
  const count = (f: (r: (typeof all)[number]) => boolean) => all.filter(f).length;
  const dueText = (due: string) => {
    const d = days(due);
    if (d === 0) return t("Today");
    if (d === -1) return t("Yesterday");
    if (d === 1) return t("Tomorrow");
    return d < 0 ? t("{n} days ago", { n: -d }) : t("In {n} days", { n: d });
  };
  return (
    <main>
      <div className="cpanel">
        <div className="cp-left"><nav className="cp-crumbs"><ControlPanel crumbs={[{ label: t("My activities") }]} /></nav></div>
        <div className="cp-mid">
          <form action="/activities" className="sbar-field" role="search">
            {sp.show && <input type="hidden" name="show" value={sp.show} />}
            {sp.when && <input type="hidden" name="when" value={sp.when} />}
            {sp.entity && <input type="hidden" name="entity" value={sp.entity} />}
            {when && <span className="chip">{when === "late" ? t("Late") : when === "today" ? t("Today") : t("Coming up")}<Link href={link({ when: undefined })} aria-label={t("Remove")}>×</Link></span>}
            {sp.entity && <span className="chip group">{sp.entity}<Link href={link({ entity: undefined })} aria-label={t("Remove")}>×</Link></span>}
            <input name="q" defaultValue={sp.q ?? ""} placeholder={t("Search activities")} aria-label={t("Search activities")} />
          </form>
        </div>
        <div className="cp-right"><span className="pager"><span>{t("{n} activities", { n: rows.length })}</span></span></div>
      </div>
      <div className="toolbar">
        <Link className={`btn ${scope === "mine" ? "" : "ghost"}`} href={link({ show: undefined })}>{t("Assigned to me")}</Link>
        <Link className={`btn ${scope === "planned" ? "" : "ghost"}`} href={link({ show: "planned" })}>{t("I planned for others")}</Link>
        <Link href={link({ when: undefined })} className={`chip${when ? "" : " on"}`}>{t("All")} {all.length}</Link>
        <Link href={link({ when: "late" })} className={`chip${when === "late" ? " on" : ""}`}>{t("Late")} {count((r) => r.late)}</Link>
        <Link href={link({ when: "today" })} className={`chip${when === "today" ? " on" : ""}`}>{t("Today")} {count((r) => !r.late && r.due_on === today)}</Link>
        <Link href={link({ when: "later" })} className={`chip${when === "later" ? " on" : ""}`}>{t("Coming up")} {count((r) => !r.late && r.due_on > today)}</Link>
      </div>
      {rows.length === 0 ? (
        <p className="muted">{all.length === 0 ? t("Nothing planned. Plan an activity from any record.") : t("No activities match.")}</p>
      ) : (
        <table className="data acts-table">
          <thead><tr><th>{t("Summary")}</th><th>{t("Document")}</th><th>{scope === "planned" ? t("Assigned to") : t("Planned by")}</th><th>{t("Due")}</th><th /></tr></thead>
          <tbody>
            {rows.map((a) => {
              const href = recordHref(a.entity, a.record_id);
              return (
                <tr key={a.id}>
                  <td><span className="badge">{kind[a.kind]}</span> {a.summary}</td>
                  <td>{href ? <Link href={href}>{a.record_label ?? a.entity}</Link> : (a.record_label ?? a.entity)}</td>
                  <td>{scope === "planned" ? a.assignee : a.planner}</td>
                  <td className={a.late ? "due late" : "due"}>{dueText(a.due_on)}</td>
                  <td>{a.mine && <form action={completeActivityAction}><input type="hidden" name="id" value={a.id} /><button className="btn ghost small" type="submit">✓ {t("Done")}</button></form>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </main>
  );
}
