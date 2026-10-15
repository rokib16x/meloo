import Link from "next/link";
import { catalogue } from "@modules/index";
import { listParties } from "@modules/contacts/service";
import { listProjects, portfolio, quotePipeline } from "@modules/interior/service";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../ui/form";
import { orNotFound, userCan } from "../ui/can";
import { projectAction } from "./actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;
const BADGE = { lead: "", quoted: "info", active: "ok", handover: "warn", closed: "", cancelled: "bad" } as const;

export default async function Projects() {
  const s = await requireSession();
  const projects = await orNotFound(listProjects(s));
  const fin = new Map((await portfolio(s).catch(() => [])).map((r) => [r.project_id, r]));
  const pipe = await quotePipeline(s).catch(() => null);
  const canNew = await userCan(s, "interior.project", "create");
  const [clients, outlets] = canNew ? await Promise.all([listParties(s, { pageSize: 200 }), outletChoices(s, catalogue, "interior.project", "create")]) : [{ rows: [] }, []];
  return (
    <main>
      <h1>Projects</h1>
      {pipe && (
        <div className="grid">
          <section className="card"><h3>Quoted</h3><p className="num big-number">{pipe.sent_value}</p><p className="muted">value of original quotations sent</p></section>
          <section className="card"><h3>Won</h3><p className="num big-number">{pipe.accepted_value}</p><p className="muted">{pipe.win_rate}% of the value sent</p></section>
        </div>
      )}
      <div className="scroll" style={{ marginTop: 16 }}><table className="data">
        <thead><tr><th>Project</th><th>Client</th><th>Status</th><th>Phases</th><th style={right}>Contract</th><th style={right}>Spent</th><th style={right}>Invoiced</th><th style={right}>Forecast margin</th></tr></thead>
        <tbody>
          {projects.map((p) => {
            const f = fin.get(p.id);
            return (
              <tr key={p.id}>
                <td><Link href={`/interior/projects/${p.id}`}>{p.number}</Link> {p.name}</td><td>{p.client_name}</td><td><span className={`badge ${BADGE[p.status]}`}>{p.status}</span></td>
                <td>{p.phases > 0 ? `${p.phases_done}/${p.phases}` : "—"}{f && f.progress_pct > 0 && <span className="muted"> · {f.progress_pct}%</span>}</td>
                <td className="num" style={right}>{p.contract_subtotal}</td><td className="num" style={right}>{f?.spent ?? "—"}</td><td className="num" style={right}>{f?.invoiced ?? "—"}</td><td className="num" style={right}><strong>{p.contract_subtotal === "0.00" ? "—" : f?.forecast_margin}</strong></td>
              </tr>
            );
          })}
          {projects.length === 0 && <tr><td colSpan={8} className="muted">No projects yet.</td></tr>}
        </tbody>
      </table></div>
      {canNew && (
        <div className="card" style={{ maxWidth: 480, marginTop: 16 }}>
          <h3>Open a project</h3>
          <Form action={projectAction} submit="Open project">
            <label>Name<input name="name" required placeholder="Gulshan apartment" /></label>
            <label>Client<select name="clientId">{clients.rows.filter((c) => c.is_customer).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label>Site address<input name="siteAddress" /></label>
            <label>Branch<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            <label>Start<input type="date" name="startOn" /></label>
            <label>Target end<input type="date" name="targetEndOn" /></label>
          </Form>
        </div>
      )}
    </main>
  );
}
