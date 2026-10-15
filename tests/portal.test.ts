import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { listInvoices, postInvoice, saveInvoice } from "../modules/billing/service";
import { inviteToPortal, portalAccount, portalInvoice, portalStatus } from "../modules/billing/portal";
import { completePasswordReset } from "../src/platform/auth/reset";
import { login, resolveSession } from "../src/platform/auth/session";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, effectiveGroups, visibleMenus, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, slug: string, hq: string;
let boss: Ctx, clerk: Ctx;
let a: string, b: string, invA: string, invB: string;
const token = async (email: string) => /token=(\S+)/.exec((await withTenant(t, (tx) => tx.query("SELECT body FROM outbox WHERE to_email = $1 ORDER BY created_at DESC LIMIT 1", [email]))).rows[0].body)![1]!;

beforeAll(async () => {
  await freshDb();
  process.env.MELOO_BASE_URL = "https://erp.example.test";
  t = await newTenant("portal");
  slug = (await withTenant(t, (tx) => tx.query("SELECT slug FROM tenant"))).rows[0].slug;
  await installModules(t, catalogue, ["billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Billing Manager", "Chief Accountant", "Contacts Manager"].map(id));
  clerk = await newUser(t, "cle");
  await setUserRoles(boss, clerk.userId, [id("Invoicing Reader")]);
  hq = await withTenant(t, rootOutletId);
  a = (await createParty(boss, { name: "Alpha Ltd", email: "pay@alpha.test", isCustomer: true })).id;
  b = (await createParty(boss, { name: "Beta Ltd", email: "pay@beta.test", isCustomer: true })).id;
  const mk = async (p: string, amount: string) => (await postInvoice(boss, (await saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: p, invoiceDate: "2026-01-05", termsDays: 10, lines: [{ description: "Work", qty: "1", unitPrice: amount, taxRate: "15" }] })).id)).id;
  invA = await mk(a, "100");
  invB = await mk(b, "999");
});
afterAll(closePools);

describe("customer portal", () => {
  it("invites a customer, who then sees only their own invoices", async () => {
    await expect(inviteToPortal(clerk, { partyId: a })).rejects.toBeInstanceOf(ForbiddenError);
    await inviteToPortal(boss, { partyId: a });
    expect((await portalStatus(boss, a)).invited).toBe(true);
    expect(await completePasswordReset(await token("pay@alpha.test"), "alpha-good-password")).toBe("ok");
    const session = await login(slug, "pay@alpha.test", "alpha-good-password");
    expect(session).toBeTruthy();
    const me = (await resolveSession(session!.token))!;
    const acct = await portalAccount(me);
    expect(acct.party.name).toBe("Alpha Ltd");
    expect(acct.invoices.map((i) => i.id)).toEqual([invA]);
    expect(acct.owed).toEqual([{ currency: null, amount: "115.00" }]);
    expect(acct.invoices[0]!.overdue).toBe(true);
    expect((await portalInvoice(me, invA)).total).toBe("115.00");
    await expect(portalInvoice(me, invB)).rejects.toThrow(/wasn't found/); // another customer's, same answer as a missing one
  });

  it("gives the portal sign-in no rights in the rest of the app, and only its own menu", async () => {
    const me = (await resolveSession((await login(slug, "pay@alpha.test", "alpha-good-password"))!.token))!;
    await expect(listInvoices(me)).rejects.toBeInstanceOf(ForbiddenError);
    const menus = await withTenant(t, (tx) => visibleMenus(tx, me));
    expect(menus.map((m) => m.route)).toEqual(["/portal"]);
    expect((await withTenant(t, (tx) => effectiveGroups(tx, me.userId))).some((g) => g.key === "billing.manager")).toBe(false);
  });

  it("resends rather than duplicating, and refuses an address someone else already uses", async () => {
    await inviteToPortal(boss, { partyId: a });
    expect((await withTenant(t, (tx) => tx.query("SELECT 1 FROM app_user WHERE email = 'pay@alpha.test'"))).rowCount).toBe(1);
    await withTenant(t, (tx) => tx.query("UPDATE party SET email = 'pay@alpha.test' WHERE id = $1", [b]));
    await expect(inviteToPortal(boss, { partyId: b })).rejects.toThrow(/already has a sign-in/);
  });
});

describe("home overview", () => {
  it("shows the figures a person may see, and leaves out what they may not", async () => {
    const { overviewFor } = await import("../modules/base/overview");
    const f = await overviewFor(boss);
    expect(f.find((x) => x.key === "invoiced")?.value).toBe("0.00"); // invoices are dated January, this month is later
    expect(f.find((x) => x.key === "overdue")?.value).toBe("1263.85"); // 115 from Alpha and 1148.85 (999 plus 15% VAT) from Beta
    const nobody = await newUser(t, "nobody");
    expect(await overviewFor(nobody)).toEqual([]);
  });
});
