import { spawn } from "node:child_process";

/**
 * Optional virus scan. Set MELOO_SCAN_COMMAND to a program that reads the file on standard input and exits 0 when it is clean
 * (for example `clamdscan --no-summary --stream -` with ClamAV). A non-zero exit, a crash or a timeout refuses the upload.
 * Without the setting nothing is scanned. The command is split on spaces and run without a shell.
 */
export async function scanUpload(data: Buffer): Promise<"clean" | "infected" | "skipped"> {
  const cmd = process.env.MELOO_SCAN_COMMAND?.trim();
  if (!cmd) return "skipped";
  const [bin, ...args] = cmd.split(/\s+/);
  return new Promise((resolve) => {
    const child = spawn(bin!, args, { stdio: ["pipe", "ignore", "ignore"] });
    const timer = setTimeout(() => { child.kill("SIGKILL"); resolve("infected"); }, 30_000);
    child.on("error", () => { clearTimeout(timer); resolve("infected"); });
    child.on("close", (code) => { clearTimeout(timer); resolve(code === 0 ? "clean" : "infected"); });
    child.stdin.on("error", () => undefined);
    child.stdin.end(data);
  });
}
