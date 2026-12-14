import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { journalAudit, verifyChain } from "../modules/accounting/integrity";
import { listAccounts, listJournals, postMove, saveDraftMove } from "../modules/accounting/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withAdmin, withTenant } from "./helpers";

let t: string;
let boss: Ctx, clerk: Ctx;
let hq: string, gen: string, cash: string, equity: string;
const TODAY = new Date().toISOString().slice(0, 10);

const entry = async (amount: string, date = TODAY) => {
  const d = await saveDraftMove(boss, { journalId: gen, outletId: hq, date, narration: "Owner money", lines: [{ accountId: cash, debit: amount }, { accountId: equity, credit: amount }] });
  return postMove(boss, d.id);
};

beforeAll(async () => {
  await freshDb();
  t = await newTenant("integrity");
  await installModules(t, catalogue, ["accounting"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant"].map((n) => roles.find((r) => r.name === n)!.id));
  clerk = await newUser(t, "clerk");
  await setUserRoles(boss, clerk.userId, [roles.find((r) => r.name === "Accountant")!.id]);
  hq = await withTenant(t, rootOutletId);
  gen = (await listJournals(boss)).find((j) => j.code === "GEN")!.id;
  const accounts = await listAccounts(boss);
  cash = accounts.find((a) => a.subtype === "cash")!.id;
  equity = accounts.find((a) => a.type === "equity")!.id;
});
afterAll(closePools);

describe("secured entries", () => {
  it("chains every posted entry of a journal and finds an entry changed behind the application's back", async () => {
    const a = await entry("100.00");
    const b = await entry("200.00");
    await entry("300.00");
    let gen0 = (await verifyChain(boss)).find((c) => c.journal_code === "GEN")!;
    expect(gen0).toMatchObject({ secured: 3, unsecured: 0, broken: [], first_number: a.number });

    // Someone with database access edits a posted amount with the guards switched off.
    await withAdmin(async (tx) => {
      await tx.query("SET LOCAL session_replication_role = replica");
      await tx.query("UPDATE move_line SET debit = 250 WHERE move_id = $1 AND debit > 0", [b.id]);
      await tx.query("UPDATE move_line SET credit = 250 WHERE move_id = $1 AND credit > 0", [b.id]);
    });
    gen0 = (await verifyChain(boss)).find((c) => c.journal_code === "GEN")!;
    expect(gen0.broken).toEqual([{ number: b.number, problem: "changed" }]);

    // Putting it back makes the chain whole again.
    await withAdmin(async (tx) => {
      await tx.query("SET LOCAL session_replication_role = replica");
      await tx.query("UPDATE move_line SET debit = 200 WHERE move_id = $1 AND debit > 0", [b.id]);
      await tx.query("UPDATE move_line SET credit = 200 WHERE move_id = $1 AND credit > 0", [b.id]);
    });
    expect((await verifyChain(boss)).find((c) => c.journal_code === "GEN")!.broken).toEqual([]);
  });

  it("finds a removed entry, both as a hole in the chain and as a gap in the numbering", async () => {
    const x = await entry("10.00");
    await entry("20.00");
    await withAdmin(async (tx) => {
      await tx.query("SET LOCAL session_replication_role = replica");
      await tx.query("DELETE FROM move_hash WHERE move_id = $1", [x.id]);
      await tx.query("DELETE FROM move_line WHERE move_id = $1", [x.id]);
      await tx.query("DELETE FROM move WHERE id = $1", [x.id]);
    });
    const broken = (await verifyChain(boss)).find((c) => c.journal_code === "GEN")!.broken;
    expect(broken.map((b) => b.problem)).toContain("missing");
    const { series } = await journalAudit(boss);
    const n = Number(x.number!.split("-").pop());
    expect(series.find((s) => s.journal_code === "GEN")!.gaps).toContainEqual({ from: n, to: n });
  });

  it("finds the last entries of a journal removed, which leave the chain itself whole", async () => {
    const z = await entry("7.00");
    await withAdmin(async (tx) => {
      await tx.query("SET LOCAL session_replication_role = replica");
      await tx.query("DELETE FROM move_hash WHERE move_id = $1", [z.id]);
      await tx.query("DELETE FROM move_line WHERE move_id = $1", [z.id]);
      await tx.query("DELETE FROM move WHERE id = $1", [z.id]);
    });
    const n = Number(z.number!.split("-").pop());
    const gen = (await journalAudit(boss)).series.find((s) => s.series === z.number!.replace(/-\d+$/, ""))!;
    expect(gen.gaps).toContainEqual({ from: n, to: n });
  });

  it("counts entries dated before the one numbered before them, and is for accounting managers only", async () => {
    const last = String(Number(TODAY.slice(0, 4)) - 1);
    await entry("5.00", `${last}-12-31`);
    await entry("6.00", `${last}-01-02`); // numbered after the 31 December entry, but dated before it
    const series = (await journalAudit(boss)).series.find((s) => s.series === `GEN/${last}`)!;
    expect(series).toMatchObject({ entries: 2, out_of_order: 1, gaps: [] });
    await expect(journalAudit(clerk)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(verifyChain(clerk)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
