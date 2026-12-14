import Link from "next/link";
import { catalogue } from "@modules/index";
import { listParties } from "@modules/contacts/service";
import { listProjects, portfolio, quotePipeline } from "@modules/interior/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../ui/form";
import { orNotFound, userCan } from "../ui/can";
import { projectAction } from "./actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;
const BADGE = { lead: "", quoted: "info", active: "ok", handover: "warn", closed: "", cancelled: "bad" } as const;

export default async function Projects() {
  const s = await requireSession();
  const t = await getT();
  const projects = await orNotFound(listProjects(s));
  const fin = new Map((await portfolio(s).catch(() => [])).map((r) => [r.project_id, r]));
  const pipe = await quotePipeline(s).catch(() => null);
  const canNew = await userCan(s, "interior.project", "create");
  const [clients, outlets] = canNew ? await Promise.all([listParties(s, { pageSize: 200 }), outletChoices(s, catalogue, "interior.project", "create")]) : [{ rows: [] }, []];
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Projects") }]} />
      {pipe && (
        <div className="grid">
          <section className="card"><h3>{t("Quoted")}</h3><p className="num big-number">{pipe.sent_value}</p><p className="muted">{t("value of original quotations sent")}</p></section>
          <section className="card"><h3>{t("Won")}</h3><p className="num big-number">{pipe.accepted_value}</p><p className="muted">{t("{pct}% of the value sent", { pct: pipe.win_rate })}</p></section>
        </div>
      )}
      <div className="scroll" style={{ marginTop: 16 }}><table className="data">
        <thead><tr><th>{t("Project")}</th><th>{t("Client")}</th><th>{t("Status")}</th><th>{t("Phases")}</th><th style={right}>{t("Contract")}</th><th style={right}>{t("Spent")}</th><th style={right}>{t("Invoiced")}</th><th style={right}>{t("Forecast margin")}</th></tr></thead>
        <tbody>
          {projects.map((p) => {
            const f = fin.get(p.id);
            return (
              <tr key={p.id}>
                <td><Link href={`/interior/projects/${p.id}`}>{p.number}</Link> {p.name}</td><td>{p.client_name}</td><td><span className={`badge ${BADGE[p.status]}`}>{p.status === "lead" ? t("Lead") : p.status === "quoted" ? t("Quoted") : p.status === "active" ? t("Active") : p.status === "handover" ? t("Handover") : p.status === "closed" ? t("Closed") : t("Cancelled")}</span></td>
                <td>{p.phases > 0 ? `${p.phases_done}/${p.phases}` : "—"}{f && f.progress_pct > 0 && <span className="muted"> · {f.progress_pct}%</span>}</td>
                <td className="num" style={right}>{p.contract_subtotal}</td><td className="num" style={right}>{f?.spent ?? "—"}</td><td className="num" style={right}>{f?.invoiced ?? "—"}</td><td className="num" style={right}><strong>{p.contract_subtotal === "0.00" ? "—" : f?.forecast_margin}</strong></td>
              </tr>
            );
          })}
          {projects.length === 0 && <tr><td colSpan={8} className="muted">{t("No projects yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canNew && (
        <div className="card" style={{ maxWidth: 480, marginTop: 16 }}>
          <h3>{t("Open a project")}</h3>
          <Form action={projectAction} submit={t("Open project")}>
            <label>{t("Name")}<input name="name" required placeholder={t("Gulshan apartment")} /></label>
            <label>{t("Client")}<select name="clientId">{clients.rows.filter((c) => c.is_customer).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label>{t("Site address")}<input name="siteAddress" /></label>
            <label>{t("Branch")}<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            <label>{t("Start")}<input type="date" name="startOn" /></label>
            <label>{t("Target end")}<input type="date" name="targetEndOn" /></label>
          </Form>
        </div>
      )}
    </main>
  );
}
