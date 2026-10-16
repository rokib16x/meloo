import Link from "next/link";
import { catalogue } from "@modules/index";
import { myActivities } from "@/platform/records/chatter";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { ControlPanel } from "../ui/kit/control-panel";
import { completeActivityAction } from "../ui/kit/chatter-actions";
import { recordHref } from "../ui/record-links";

export const dynamic = "force-dynamic";

export default async function ActivitiesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { show } = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const scope = show === "planned" ? "planned" : "mine";
  const rows = await myActivities(s, catalogue, scope);
  const kind: Record<string, string> = { todo: t("To-do"), call: t("Call"), email: t("Email"), meeting: t("Meeting"), upload: t("Upload a document") };
  const today = new Date().toISOString().slice(0, 10);
  const groups = [
    { key: "late", title: t("Late"), items: rows.filter((r) => r.late) },
    { key: "today", title: t("Today"), items: rows.filter((r) => !r.late && r.due_on === today) },
    { key: "later", title: t("Coming up"), items: rows.filter((r) => !r.late && r.due_on > today) },
  ];
  return (
    <main style={{ maxWidth: 860 }}>
      <ControlPanel crumbs={[{ label: t("My activities") }]} />
      <div className="toolbar">
        <Link className={`btn ${scope === "mine" ? "" : "ghost"}`} href="/activities">{t("Assigned to me")}</Link>
        <Link className={`btn ${scope === "planned" ? "" : "ghost"}`} href="/activities?show=planned">{t("I planned for others")}</Link>
      </div>
      {rows.length === 0 && <p className="muted">{t("Nothing planned. Plan an activity from any record.")}</p>}
      {groups.filter((g) => g.items.length).map((g) => (
        <section key={g.key}>
          <h2>{g.title} <span className="muted">{g.items.length}</span></h2>
          <ul className="todo">
            {g.items.map((a) => {
              const href = recordHref(a.entity, a.record_id);
              return (
                <li key={a.id} className={a.late ? "late" : ""}>
                  <div>
                    <strong>{kind[a.kind]}</strong> {a.summary}<br />
                    <span className="muted">{href ? <Link href={href}>{a.record_label ?? a.entity}</Link> : (a.record_label ?? a.entity)} · {a.due_on}{scope === "planned" ? ` · ${a.assignee ?? ""}` : a.planner ? ` · ${t("planned by {name}", { name: a.planner })}` : ""}</span>
                  </div>
                  {a.mine && <form action={completeActivityAction}><input type="hidden" name="id" value={a.id} /><button className="btn ghost small" type="submit">{t("Done")}</button></form>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </main>
  );
}
