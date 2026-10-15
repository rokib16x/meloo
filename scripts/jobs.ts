// The background worker: runs due jobs for every company, over and over. Run it next to the web server: `npm run jobs`.
import "../modules";
import { closePools } from "../src/platform/db/pool";
import { runAllJobs } from "../src/platform/jobs";

const every = Number(process.env.MELOO_JOBS_INTERVAL_SECONDS ?? 10) * 1000;
const once = process.argv.includes("--once");
let stopping = false;
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => { stopping = true; });
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

console.log(once ? "Running due jobs once." : `Job worker started: checking every ${every / 1000}s. Stop with Ctrl-C.`);
try {
  do {
    try {
      const r = await runAllJobs();
      if (r.ran || r.retried || r.dead) console.log(`${new Date().toISOString()} ran ${r.ran}, will retry ${r.retried}, gave up on ${r.dead}`);
    } catch (err) {
      console.error("Job run failed:", (err as Error).message);
    }
    if (!once && !stopping) await sleep(every);
  } while (!once && !stopping);
} finally {
  await closePools();
}
