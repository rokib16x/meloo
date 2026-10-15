import "@modules/index";
import { runAllJobs } from "./index";

let started = false;

/** Check for due jobs every few seconds for as long as the server runs. One loop per process; errors never stop it. */
export function startWorker(): void {
  if (started) return;
  started = true;
  const every = Number(process.env.MELOO_JOBS_INTERVAL_SECONDS ?? 10) * 1000;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runAllJobs();
    } catch (err) {
      console.error("Job run failed:", (err as Error).message);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, every);
  timer.unref();
  console.log(`Background worker started inside the server: checking every ${every / 1000}s.`);
}
