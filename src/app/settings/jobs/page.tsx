import { requireGroup } from "@/platform/auth/next";
import { jobTypes, listJobs } from "@/platform/jobs";
import "@modules/index";
import { Form } from "../../ui/form";
import { when } from "../../ui/time";
import { retryJobAction } from "../actions";

export const dynamic = "force-dynamic";
const TONE = { queued: "info", running: "warn", done: "ok", dead: "bad" } as const;

export default async function Jobs() {
  const s = await requireGroup("base.security_admin");
  const jobs = await listJobs(s.tenantId);
  const recurring = jobTypes().filter((d) => d.everySeconds);
  return (
    <main>
      <h1>Background jobs</h1>
      <p className="lead">Work Meloo does behind the scenes: sending mail, daily weight snapshots, tidying up. A worker (<code>npm run jobs</code>) runs them; a job that keeps failing stops and waits here for you to retry it.</p>
      <p className="muted">Runs by itself: {recurring.map((d) => `${d.type} every ${d.everySeconds! >= 3600 ? `${d.everySeconds! / 3600} h` : d.everySeconds! >= 60 ? `${d.everySeconds! / 60} min` : `${d.everySeconds}s`}`).join(" · ")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>Job</th><th>Status</th><th>Tries</th><th>Run at</th><th>Problem</th><th /></tr></thead>
        <tbody>
          {jobs.map((j) => (
            <tr key={j.id}>
              <td className="mono">{j.type}</td><td><span className={`badge ${TONE[j.status as keyof typeof TONE] ?? ""}`}>{j.status}</span></td><td className="num">{j.attempts}/{j.max_attempts}</td><td>{when(j.run_at)}</td><td className="muted">{j.last_error}</td>
              <td>{j.status === "dead" && <Form action={retryJobAction} submit="Retry" className=""><input type="hidden" name="id" value={j.id} /></Form>}</td>
            </tr>
          ))}
          {jobs.length === 0 && <tr><td colSpan={6} className="muted">No jobs have run yet.</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
