/**
 * Start the background worker inside the web server when asked (MELOO_WORKER=1) or in development, so reset emails and
 * scheduled jobs run without a second process. In production run `npm run jobs` or point a scheduler at /api/jobs/run.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const on = process.env.MELOO_WORKER === "1" || (process.env.NODE_ENV !== "production" && process.env.MELOO_WORKER !== "0" && !process.env.VITEST);
  if (!on) return;
  const { startWorker } = await import("./src/platform/jobs/worker");
  startWorker();
}
