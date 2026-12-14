import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import {
  addDimensionValue, balanceSheet, createAccount, createDimension, createJournal, deleteDraftMove, generalLedger, getLockDate, getMove,
  getSettings, journalCards, listAccounts, listDimensions, listJournals, listMoves, partyBalances, postMove, profitAndLoss, profitByTag, analyticReport,
  reverseMove, saveDraftMove, setLockDate, setSetting, trialBalance, updateAccount, type Account, type Journal,
} from "../modules/accounting/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules, uninstallModule } from "../src/platform/modules/installer";
import { createOutlet, rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withAdmin, withTenant } from "./helpers";

let t: string;
let chief: Ctx, acct: Ctx, reader: Ctx, acctA: Ctx;
let hq: string, outletA: string, outletB: string;
let acc: Record<string, Account>, jr: Record<string, Journal>;
let cust: string, trading: string, cold: string, businessLine: string;

const D = "2026-03-15";
const line = (account: string, debit: string, credit: string, extra: Record<string, unknown> = {}) => ({ accountId: acc[account]!.id, debit, credit, ...extra });
const entry = (c: Ctx, lines: ReturnType<typeof line>[], extra: Record<string, unknown> = {}) =>
  saveDraftMove(c, { journalId: jr.GEN!.id, outletId: hq, date: D, lines, ...extra });
const post = async (c: Ctx, lines: ReturnType<typeof line>[], extra: Record<string, unknown> = {}) => postMove(c, (await entry(c, lines, extra)).id);

beforeAll(async () => {
  await freshDb();
  t = await newTenant("acc");
  await installModules(t, catalogue, ["accounting"]);
  const boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, [id("Owner"), id("Chief Accountant"), id("Contacts Manager")]);
  chief = boss;
  hq = await withTenant(t, rootOutletId);
  outletA = await createOutlet(boss, { parentId: hq, kind: "outlet", name: "Outlet A" });
  outletB = await createOutlet(boss, { parentId: hq, kind: "outlet", name: "Outlet B" });
  acct = await newUser(t, "ann");
  reader = await newUser(t, "rae");
  acctA = await newUser(t, "ari");
  await setUserRoles(boss, acct.userId, [id("Accountant")]);
  await setUserRoles(boss, reader.userId, [id("Accounting Reader")]);
  await setUserRoles(boss, acctA.userId, [{ roleId: id("Accountant"), scopeId: outletA }]);
  acc = Object.fromEntries((await listAccounts(chief)).map((a) => [a.code, a]));
  jr = Object.fromEntries((await listJournals(chief)).map((j) => [j.code, j]));
  cust = (await createParty(chief, { name: "Star Kebab", isCustomer: true })).id;
  const dims = await listDimensions(chief);
  businessLine = dims.find((d) => d.key === "business_line")!.id;
  trading = (await addDimensionValue(chief, { dimensionKey: "business_line", code: "TRD", name: "Trading" })).id;
  cold = (await addDimensionValue(chief, { dimensionKey: "business_line", code: "CLD", name: "Cold storage" })).id;
});
afterAll(closePools);

describe("a new company's books", () => {
  it("start with a chart of accounts, journals, default accounts and a business-line tag", async () => {
    expect(Object.keys(acc)).toEqual(expect.arrayContaining(["1000", "1100", "1200", "2000", "2100", "4000", "5000"]));
    expect(Object.keys(jr).sort()).toEqual(["BNK", "CSH", "GEN", "PUR", "SAL"]);
    const settings = await getSettings(chief);
    expect(settings.receivable).toBe(acc["1100"]!.id);
    expect(settings.vat_output).toBe(acc["2100"]!.id);
    expect((await listDimensions(chief)).map((d) => d.key)).toEqual(["business_line"]);
  });
});

describe("entries", () => {
  it("are drafts until posted; posting numbers them per journal and year", async () => {
    const d = await entry(acct, [line("1000", "100", "0"), line("4000", "0", "100")]);
    expect(d).toMatchObject({ status: "draft", number: null });
    expect((await trialBalance(chief)).rows).toEqual([]); // drafts are not in the books
    const p = await postMove(acct, d.id);
    expect(p).toMatchObject({ status: "posted", number: "GEN/2026-00001" });
    expect((await post(acct, [line("1000", "5", "0"), line("4000", "0", "5")])).number).toBe("GEN/2026-00002");
    expect((await post(acct, [line("1000", "5", "0"), line("4000", "0", "5")], { date: "2027-01-02" })).number).toBe("GEN/2027-00001");
  });

  it("must balance, have two lines and be well-formed; a failed post leaves a draft", async () => {
    const bad = await entry(acct, [line("1000", "100", "0"), line("4000", "0", "99.99")]);
    await expect(postMove(acct, bad.id)).rejects.toThrow("doesn't balance");
    expect((await getMove(acct, bad.id)).status).toBe("draft");
    const one = await entry(acct, [line("1000", "100", "0")]);
    await expect(postMove(acct, one.id)).rejects.toThrow("at least two lines");
    await expect(entry(acct, [line("1000", "10", "10"), line("4000", "0", "0")])).rejects.toThrow("either a debit or a credit");
    await expect(entry(acct, [line("1000", "-1", "0"), line("4000", "0", "1")])).rejects.toThrow("Enter an amount");
    await expect(entry(acct, [line("1000", "1.234", "0"), line("4000", "0", "1.23")])).rejects.toThrow("Enter an amount");
    await expect(entry(acct, [])).rejects.toBeInstanceOf(UserError);
  });

  it("add up exactly (0.1 + 0.2 = 0.3)", async () => {
    const p = await post(acct, [line("1000", "0.10", "0"), line("1000", "0.20", "0"), line("4000", "0", "0.30")]);
    const m = await getMove(acct, p.id);
    expect([m.total_debit, m.total_credit]).toEqual(["0.30", "0.30"]);
  });

  it("receivable and payable lines need a customer or supplier", async () => {
    const d = await entry(acct, [line("1100", "50", "0"), line("4000", "0", "50")]);
    await expect(postMove(acct, d.id)).rejects.toThrow("need a customer or supplier");
    const ok = await entry(acct, [line("1100", "50", "0", { partyId: cust, dueDate: "2026-04-15" }), line("4000", "0", "50")]);
    expect((await postMove(acct, ok.id)).status).toBe("posted");
  });

  it("can be edited and deleted while drafts, never after posting", async () => {
    const d = await entry(acct, [line("1000", "10", "0"), line("4000", "0", "10")]);
    const e = await saveDraftMove(acct, { id: d.id, journalId: jr.GEN!.id, outletId: hq, date: D, ref: "edited", lines: [line("1000", "20", "0"), line("4000", "0", "20")] });
    expect(e.ref).toBe("edited");
    await deleteDraftMove(acct, d.id);
    const p = await post(acct, [line("1000", "10", "0"), line("4000", "0", "10")]);
    await expect(saveDraftMove(acct, { id: p.id, journalId: jr.GEN!.id, outletId: hq, date: D, lines: [line("1000", "1", "0"), line("4000", "0", "1")] })).rejects.toThrow("Posted entries can't be changed");
    await expect(deleteDraftMove(acct, p.id)).rejects.toThrow("Posted entries can't be deleted");
  });

  it("are frozen in the database itself, even for raw SQL", async () => {
    const p = await post(acct, [line("1000", "7", "0"), line("4000", "0", "7")]);
    const run = (sql: string, ...args: unknown[]) => withTenant(t, (tx) => tx.query(sql, args));
    await expect(run("UPDATE move SET narration = 'x' WHERE id = $1", p.id)).rejects.toThrow(/cannot be changed/);
    await expect(run("DELETE FROM move WHERE id = $1", p.id)).rejects.toThrow(/only drafts/);
    await expect(run("UPDATE move_line SET debit = 1 WHERE move_id = $1", p.id)).rejects.toThrow(/not a draft/);
    await expect(run("DELETE FROM move_line WHERE move_id = $1", p.id)).rejects.toThrow(/not a draft/);
    await expect(run("INSERT INTO move_line (tenant_id, move_id, seq, outlet_id, account_id, debit) VALUES ($1,$2,99,$3,$4,1)", t, p.id, hq, acc["1000"]!.id)).rejects.toThrow(/not a draft/);
    await expect(run("INSERT INTO move (tenant_id, outlet_id, journal_id, status, number, move_date, created_by, posted_at) VALUES ($1,$2,$3,'posted','X',$4,$5,now())", t, hq, jr.GEN!.id, D, acct.userId)).rejects.toThrow(/created as drafts/);
  });

  it("an unbalanced entry can't be posted by raw SQL either", async () => {
    const d = await entry(acct, [line("1000", "10", "0"), line("4000", "0", "9")]);
    await expect(withTenant(t, (tx) => tx.query("UPDATE move SET status = 'posted', number = 'ZZ/1', posted_at = now() WHERE id = $1", [d.id]))).rejects.toThrow(/not balanced/);
  });
});

describe("reversals", () => {
  it("post an equal and opposite entry, once; only chief accountants reverse", async () => {
    const before = await trialBalance(chief);
    const p = await post(acct, [line("1000", "400", "0"), line("4000", "0", "400", { tags: { [businessLine]: trading } })]);
    await expect(reverseMove(acct, p.id)).rejects.toBeInstanceOf(ForbiddenError);
    const r = await reverseMove(chief, p.id, { date: D });
    expect(r).toMatchObject({ status: "posted", reverses_move_id: p.id, ref: `Reversal of ${p.number}` });
    const view = await getMove(chief, r.id);
    expect(view.lines.map((l) => [l.account_code, l.debit, l.credit])).toEqual([["1000", "0.00", "400.00"], ["4000", "400.00", "0.00"]]);
    expect(view.lines[1]!.tags).toEqual([expect.objectContaining({ value: "Trading" })]); // tags are copied
    await expect(reverseMove(chief, p.id)).rejects.toThrow("already been reversed");
    await expect(reverseMove(chief, r.id)).rejects.toThrow("can't be reversed");
    expect((await trialBalance(chief)).rows.map((x) => [x.code, x.balance])).toEqual(before.rows.map((x) => [x.code, x.balance])); // net zero
  });

  it("drafts can't be reversed", async () => {
    const d = await entry(acct, [line("1000", "1", "0"), line("4000", "0", "1")]);
    await expect(reverseMove(chief, d.id)).rejects.toThrow("Only posted");
  });
});

describe("closing the books", () => {
  it("a lock date stops posting on or before it, and only moves forward", async () => {
    const d = await entry(acct, [line("1000", "3", "0"), line("4000", "0", "3")], { date: "2026-01-10" });
    await expect(setLockDate(acct, "2026-01-31")).rejects.toBeInstanceOf(ForbiddenError);
    await setLockDate(chief, "2026-01-31");
    expect(await getLockDate(reader)).toBe("2026-01-31");
    await expect(postMove(acct, d.id)).rejects.toThrow("books are closed");
    await expect(postMove(acct, (await entry(acct, [line("1000", "3", "0"), line("4000", "0", "3")], { date: "2026-01-31" })).id)).rejects.toThrow("books are closed");
    expect((await post(acct, [line("1000", "3", "0"), line("4000", "0", "3")], { date: "2026-02-01" })).status).toBe("posted");
    await expect(setLockDate(chief, "2026-01-01")).rejects.toThrow("can't be reopened");
    const p = await post(acct, [line("1000", "9", "0"), line("4000", "0", "9")], { date: "2026-02-10" });
    await setLockDate(chief, "2026-02-28");
    await expect(reverseMove(chief, p.id, { date: "2026-02-15" })).rejects.toThrow("books are closed"); // reversals respect the lock
    await reverseMove(chief, p.id, { date: "2026-03-01" });
  });
});

describe("tags (analytic dimensions)", () => {
  it("a tag value must belong to the category it is used for", async () => {
    await createDimension(chief, { key: "vehicle", name: "Vehicle" });
    const van = await addDimensionValue(chief, { dimensionKey: "vehicle", code: "DH-11", name: "Van DH-11" });
    await expect(entry(acct, [line("1000", "5", "0"), line("4000", "0", "5", { tags: { [businessLine]: van.id } })])).rejects.toThrow("doesn't exist or doesn't belong");
  });

  it("only managers manage categories and values; codes are unique", async () => {
    await expect(createDimension(acct, { key: "project", name: "Project" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(addDimensionValue(acct, { dimensionKey: "vehicle", code: "X", name: "X" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(addDimensionValue(chief, { dimensionKey: "vehicle", code: "DH-11", name: "dup" })).rejects.toThrow("already used");
    await expect(createDimension(chief, { key: "vehicle", name: "again" })).rejects.toThrow("already exists");
  });
});

describe("reports", () => {
  let tid: string;
  beforeAll(async () => {
    // A fresh company so report totals are easy to reason about.
    tid = await newTenant("rep");
    await installModules(tid, catalogue, ["accounting"]);
    const o = await newUser(tid, "olive", "Owner");
    const roles = await listRoles(o);
    await setUserRoles(o, o.userId, ["Owner", "Chief Accountant", "Contacts Manager"].map((n) => roles.find((r) => r.name === n)!.id));
    const a = Object.fromEntries((await listAccounts(o)).map((x) => [x.code, x.id]));
    const j = Object.fromEntries((await listJournals(o)).map((x) => [x.code, x.id]));
    const root = await withTenant(tid, rootOutletId);
    const dims = await listDimensions(o);
    const bl = dims.find((d) => d.key === "business_line")!.id;
    const trd = (await addDimensionValue(o, { dimensionKey: "business_line", code: "TRD", name: "Trading" })).id;
    const cld = (await addDimensionValue(o, { dimensionKey: "business_line", code: "CLD", name: "Cold storage" })).id;
    const customer = (await createParty(o, { name: "Star Kebab", isCustomer: true })).id;
    const mv = (date: string, lines: { account: string; d?: string; c?: string; party?: string; due?: string; tag?: string }[]) =>
      saveDraftMove(o, { journalId: j.GEN!, outletId: root, date, lines: lines.map((l) => ({ accountId: a[l.account]!, debit: l.d ?? "0", credit: l.c ?? "0", partyId: l.party, dueDate: l.due, tags: l.tag ? { [bl]: l.tag } : undefined })) }).then((m) => postMove(o, m.id));
    await mv("2026-01-05", [{ account: "1000", d: "10000" }, { account: "3000", c: "10000" }]); // capital in
    await mv("2026-02-01", [{ account: "1100", d: "1150", party: customer, due: "2026-03-01" }, { account: "4000", c: "1000", tag: trd }, { account: "2100", c: "150" }]); // trading sale
    await mv("2026-02-10", [{ account: "1100", d: "500", party: customer, due: "2026-03-10" }, { account: "4100", c: "500", tag: cld }]); // cold storage rent
    await mv("2026-02-12", [{ account: "5000", d: "600", tag: trd }, { account: "1000", c: "600" }]); // cost of the trading sale
    await mv("2026-02-20", [{ account: "5500", d: "100", tag: cld }, { account: "1000", c: "100" }]); // rent for the cold room
    await mv("2026-03-05", [{ account: "1000", d: "400" }, { account: "1100", c: "400", party: customer }]); // customer pays 400
    (globalThis as Record<string, unknown>).__rep = { o, a, tid, trd, cld };
  });
  const rep = () => (globalThis as Record<string, unknown>).__rep as { o: Ctx; a: Record<string, string>; trd: string; cld: string };

  it("trial balance: debits equal credits", async () => {
    const tb = await trialBalance(rep().o);
    expect(tb.total_debit).toBe(tb.total_credit);
    expect(tb.rows.find((r) => r.code === "1000")).toMatchObject({ debit: "10400.00", credit: "700.00", balance: "9700.00" });
    expect((await trialBalance(rep().o, { to: "2026-01-31" })).rows.map((r) => r.code)).toEqual(["1000", "3000"]);
  });

  it("profit and loss, overall and per tag", async () => {
    const pl = await profitAndLoss(rep().o, { from: "2026-01-01", to: "2026-12-31" });
    expect([pl.total_income, pl.total_expense, pl.profit]).toEqual(["1500.00", "700.00", "800.00"]);
    const trd = await profitAndLoss(rep().o, { from: "2026-01-01", to: "2026-12-31", tag: { dimensionKey: "business_line", valueId: rep().trd } });
    expect([trd.total_income, trd.total_expense, trd.profit]).toEqual(["1000.00", "600.00", "400.00"]);
    const by = await profitByTag(rep().o, { dimensionKey: "business_line", from: "2026-01-01", to: "2026-12-31" });
    expect(by.map((r) => [r.value, r.income, r.expense, r.profit])).toEqual([
      ["Cold storage", "500.00", "100.00", "400.00"],
      ["Trading", "1000.00", "600.00", "400.00"],
    ]);
    const feb = await profitAndLoss(rep().o, { from: "2026-02-15", to: "2026-02-28" });
    expect([feb.total_income, feb.total_expense]).toEqual(["0", "100.00"]);
  });

  it("analytic report: tagged lines by tag and month, income positive and costs negative", async () => {
    const cells = await analyticReport(rep().o, { dimensionKey: "business_line", rows: "value", cols: "month", from: "2026-01-01", to: "2026-12-31" });
    const at = (r: string | null, c: string | null) => cells.find((x) => x.row === r && x.col === c)?.total;
    expect(at("Trading", "2026-02")).toBe("400.00"); // 1000 sale less 600 cost
    expect(at("Cold storage", null)).toBe("400.00");
    expect(at(null, null)).toBe("800.00"); // the same profit as Profit and loss: every income and expense line is tagged
    const byAccount = await analyticReport(rep().o, { dimensionKey: "business_line", rows: "value", cols: "account", to: "2026-02-11" });
    const trading = byAccount.filter((x) => x.row === "Trading" && x.col); // up to 11 February: only the sale, not its cost
    expect(trading).toHaveLength(1);
    expect(trading[0]!.col!.startsWith("4000 ")).toBe(true);
    expect(trading[0]!.total).toBe("1000.00");
  });

  it("balance sheet balances, including profit not yet moved to equity", async () => {
    const bs = await balanceSheet(rep().o, "2026-12-31");
    expect(bs.current_earnings).toBe("800.00");
    expect(bs.total_assets).toBe(bs.total_liabilities_and_equity);
    expect(bs.total_assets).toBe("10950.00"); // cash 9700 + receivable 1250; owes 150 VAT + 10000 capital + 800 profit
    expect(bs.liabilities).toEqual([{ code: "2100", name: "VAT payable (output VAT)", amount: "150.00" }]);
  });

  it("general ledger shows a running balance with an opening balance", async () => {
    const gl = await generalLedger(rep().o, { accountId: rep().a["1000"]!, from: "2026-02-01" });
    expect(gl.opening).toBe("10000.00");
    expect(gl.rows.map((r) => r.balance)).toEqual(["9400.00", "9300.00", "9700.00"]);
  });

  it("customer balances", async () => {
    const pb = await partyBalances(rep().o, "receivable", "2026-12-31");
    expect(pb).toEqual([{ party_id: expect.any(String), party_name: "Star Kebab", balance: "1250.00" }]);
    expect(await partyBalances(rep().o, "receivable", "2026-02-05")).toEqual([expect.objectContaining({ balance: "1150.00" })]);
  });

  it("splits a line across tags by share, and refuses shares that don't add up to 100", async () => {
    const { o, a, trd, cld } = rep() as ReturnType<typeof rep> & { a: Record<string, string> };
    const dims = await listDimensions(o);
    const bl = dims.find((d) => d.key === "business_line")!.id;
    const gen = (await listJournals(o)).find((j) => j.code === "GEN")!.id;
    const root = (await getMove(o, (await listMoves(o, {})).rows[0]!.id)).outlet_id;
    const draft = (split: { valueId: string; share: string }[]) =>
      saveDraftMove(o, { journalId: gen, outletId: root, date: "2027-01-10", lines: [{ accountId: a["5500"]!, debit: "1000", split: { [bl]: split } }, { accountId: a["1000"]!, credit: "1000" }] });
    await expect(draft([{ valueId: trd, share: "60" }, { valueId: cld, share: "30" }])).rejects.toThrow(/add up to 100/);
    const m = await draft([{ valueId: trd, share: "60" }, { valueId: cld, share: "40" }]);
    await postMove(o, m.id);
    expect((await getMove(o, m.id)).lines[0]!.tags.map((x) => [x.value, x.share]).sort()).toEqual([["Cold storage", "40.00"], ["Trading", "60.00"]]);
    const by = await profitByTag(o, { dimensionKey: "business_line", from: "2027-01-01", to: "2027-12-31" });
    expect(by.map((r) => [r.value, r.expense])).toEqual([["Cold storage", "400.00"], ["Trading", "600.00"]]);
    const cells = await analyticReport(o, { dimensionKey: "business_line", rows: "value", cols: "month", from: "2027-01-01", to: "2027-12-31" });
    expect(cells.find((c) => c.row === null && c.col === null)?.total).toBe("-1000.00");
    const trdOnly = await profitAndLoss(o, { from: "2027-01-01", to: "2027-12-31", tag: { dimensionKey: "business_line", valueId: trd } });
    expect(trdOnly.total_expense).toBe("600.00");
  });
});

describe("who can do what", () => {
  it("readers read; accountants enter and post; only chiefs configure", async () => {
    await expect(entry(reader, [line("1000", "1", "0"), line("4000", "0", "1")])).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listMoves(reader, { status: "posted" })).total).toBeGreaterThan(0);
    await expect(createAccount(acct, { code: "7000", name: "X", type: "expense" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createJournal(acct, { code: "XX", name: "X", kind: "general" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setSetting(acct, "receivable", acc["1100"]!.id)).rejects.toBeInstanceOf(ForbiddenError);
    const a = await createAccount(chief, { code: "7000", name: "Marketing", type: "expense" });
    await expect(createAccount(chief, { code: "7000", name: "dup", type: "expense" })).rejects.toThrow("already exists");
    await updateAccount(chief, a.id, { isActive: false });
    const d = await entry(acct, [{ accountId: a.id, debit: "5", credit: "0" }, line("1000", "0", "5")]);
    await expect(postMove(acct, d.id)).rejects.toThrow("switched off");
    expect((await createJournal(chief, { code: "tr", name: "Transport", kind: "sales" })).code).toBe("TR");
  });

  it("an accountant scoped to one outlet can only enter and see that outlet's entries", async () => {
    await expect(saveDraftMove(acctA, { journalId: jr.GEN!.id, outletId: hq, date: D, lines: [line("1000", "1", "0"), line("4000", "0", "1")] })).rejects.toBeInstanceOf(ForbiddenError);
    const mine = await saveDraftMove(acctA, { journalId: jr.GEN!.id, outletId: outletA, date: D, lines: [line("1000", "11", "0"), line("4000", "0", "11")] });
    expect((await postMove(acctA, mine.id)).status).toBe("posted");
    await expect(saveDraftMove(acctA, { journalId: jr.GEN!.id, outletId: outletA, date: D, lines: [line("1000", "1", "0", { outletId: outletB }), line("4000", "0", "1")] })).rejects.toBeInstanceOf(ForbiddenError);
    const outlets = new Set((await listMoves(acctA, { pageSize: 200 })).rows.map((m) => m.outlet_id));
    expect(outlets).toEqual(new Set([outletA]));
    const tb = await trialBalance(acctA);
    expect(tb.rows.find((r) => r.code === "1000")!.balance).toBe("11.00"); // only outlet A's lines
    expect(Number((await trialBalance(chief)).rows.find((r) => r.code === "1000")!.balance)).toBeGreaterThan(11);
  });
});

describe("history is kept", () => {
  it("accounting can be disabled but not uninstalled once entries exist; other companies are separate", async () => {
    await expect(uninstallModule(t, catalogue, "accounting")).rejects.toThrow(/part of your history/);
    const other = await newTenant("acc-other");
    await installModules(other, catalogue, ["accounting"]);
    const o = await newUser(other, "olly", "Owner");
    const roles = await listRoles(o);
    await setUserRoles(o, o.userId, ["Owner", "Chief Accountant"].map((n) => roles.find((r) => r.name === n)!.id));
    expect((await listMoves(o)).total).toBe(0);
    expect((await trialBalance(o)).rows).toEqual([]);
    expect(withAdmin).toBeDefined();
  });
});

describe("the accounting dashboard", () => {
  it("has one card per active journal, with drafts to post and twelve months of activity", async () => {
    const cards = await journalCards(chief);
    const journals = (await listJournals(chief)).filter((j) => j.is_active);
    expect(cards.map((c) => c.id).sort()).toEqual(journals.map((j) => j.id).sort());
    const gen = cards.find((c) => c.code === "GEN")!;
    expect(gen.drafts).toBe((await listMoves(chief, { status: "draft", journalId: gen.id, pageSize: 1 })).total);
    expect(gen.months).toHaveLength(12);
    expect(gen.balance).toBeNull();
    expect(typeof cards.find((c) => c.kind === "bank")!.balance).toBe("string");
  });
});
