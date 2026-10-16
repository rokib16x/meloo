import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { listLeads, saveTeam } from "../modules/crm/service";
import { setTeamMembers } from "../modules/crm/depth";
import { closeTicket, listTickets } from "../modules/helpdesk/service";
import { addressOf, createAlias, deleteAlias, listAliases, listInbound, receiveInbound, renewAlias, setAliasActive } from "../modules/mail_gateway/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { UserError } from "../src/platform/errors";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, nobody: Ctx, ticketToken: string, leadToken: string;

beforeAll(async () => {
  await freshDb();
  t = await newTenant("mailgw");
  boss = await newUser(t, "boss", "Owner");
  await installModules(t, catalogue, ["mail_gateway", "helpdesk", "crm", "contacts"]);
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Inbound Mail Manager", "Helpdesk Manager", "CRM Manager", "Contacts Manager"].map(id));
  nobody = await newUser(t, "nobody");
  await createParty(boss, { name: "Star Kebab", email: "owner@starkebab.test", isCustomer: true });
});
afterAll(closePools);

describe("reading a sender", () => {
  it("takes the address out of 'Name <address>' and lower-cases it", () => {
    expect(addressOf("Nadia Rahman <Nadia@Cafe.Test>")).toBe("nadia@cafe.test");
    expect(addressOf("plain@x.test")).toBe("plain@x.test");
    expect(addressOf("no address here")).toBeNull();
  });
});

describe("addresses", () => {
  it("are made by managers, named once, and give their private web address only once", async () => {
    const a = await createAlias(boss, { name: "Support", target: "ticket" });
    const b = await createAlias(boss, { name: "Sales", target: "lead" });
    ticketToken = a.token;
    leadToken = b.token;
    expect(a.token.startsWith(`${t}.`)).toBe(true);
    await expect(createAlias(boss, { name: "Support", target: "ticket" })).rejects.toBeInstanceOf(UserError);
    await expect(createAlias(nobody, { name: "x", target: "lead" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createAlias(boss, { name: "Bad", target: "invoice" as "lead" })).rejects.toBeInstanceOf(UserError);
    const list = await listAliases(boss);
    expect(list.map((x) => [x.name, x.target, x.received])).toEqual([["Sales", "lead", 0], ["Support", "ticket", 0]]);
    const raw = await withTenant(t, async (tx) => (await tx.query("SELECT token_hash FROM mail_alias")).rows.map((r) => r.token_hash as string));
    expect(raw.every((h) => !a.token.includes(h) && h.length === 64)).toBe(true);
  });
});

describe("a message for a ticket address", () => {
  it("opens a ticket in the first team, from the customer when the address matches a contact", async () => {
    const r = await receiveInbound(ticketToken, { from: "Owner <owner@starkebab.test>", subject: "Printer jams again", text: "It jams every morning.", messageId: "<m1@mail.test>" });
    expect(r).toMatchObject({ outcome: "created" });
    const tk = (await listTickets(boss, {})).rows[0]!;
    expect(tk).toMatchObject({ subject: "Printer jams again", channel: "email", customer_name: "Star Kebab", customer_email: "owner@starkebab.test", stage_name: "New" });
    expect(tk.description).toBe("It jams every morning.");
  });

  it("adds a customer's answer to the ticket it names as a note, and reopens a closed one", async () => {
    const tk = (await listTickets(boss, {})).rows[0]!;
    await closeTicket(boss, tk.id);
    const r = await receiveInbound(ticketToken, { from: "owner@starkebab.test", subject: `Re: [${tk.number}] Printer jams again`, text: "Still broken, please call.", messageId: "<m2@mail.test>" });
    expect(r).toMatchObject({ outcome: "replied", detail: `Added to ${tk.number}.` });
    expect((await listTickets(boss, {})).total).toBe(1); // no second ticket
    const notes = await withTenant(t, async (tx) => (await tx.query("SELECT body FROM record_note WHERE record_id = $1", [tk.id])).rows.map((x) => x.body as string));
    expect(notes[0]).toContain("Still broken, please call.");
    expect((await listTickets(boss, {})).rows[0]!.is_closed).toBe(false);
  });

  it("ignores repeats of a message, automatic replies and bounces, and empty mail", async () => {
    expect(await receiveInbound(ticketToken, { from: "owner@starkebab.test", subject: "Printer jams again", text: "x", messageId: "<m1@mail.test>" })).toMatchObject({ outcome: "ignored", detail: "Already received." });
    expect(await receiveInbound(ticketToken, { from: "robot@x.test", subject: "Out of office", text: "away", autoReply: true })).toMatchObject({ outcome: "ignored" });
    expect(await receiveInbound(ticketToken, { from: "MAILER-DAEMON@mail.test", subject: "Undelivered", text: "bounce" })).toMatchObject({ outcome: "ignored" });
    expect(await receiveInbound(ticketToken, { from: "someone@x.test", subject: "", text: "" })).toMatchObject({ outcome: "ignored", detail: "Empty message." });
    expect(await receiveInbound(ticketToken, { from: "garbage", subject: "hi", text: "hi" })).toMatchObject({ outcome: "ignored", detail: "No sender address." });
    expect((await listTickets(boss, {})).total).toBe(1);
  });

  it("is cut to a safe size", async () => {
    await receiveInbound(ticketToken, { from: "big@x.test", subject: "S".repeat(1000), text: "B".repeat(50000), messageId: "<big@mail.test>" });
    const tk = (await listTickets(boss, {})).rows.find((x) => x.customer_email === "big@x.test")!;
    expect(tk.subject.length).toBeLessThanOrEqual(300);
    expect(tk.description!.length).toBeLessThanOrEqual(20000);
  });
});

describe("a message for a lead address", () => {
  it("becomes a lead from the sender, with source email, assigned by the team's rule", async () => {
    const team = await saveTeam(boss, { name: "Web sales" });
    await setTeamMembers(boss, team.id, { memberIds: [boss.userId], assignment: "balanced" });
    const r = await receiveInbound(leadToken, { from: "Karim <karim@shop.test>", fromName: "Karim", subject: "Price list please", text: "Please send your wholesale prices." });
    expect(r).toMatchObject({ outcome: "created" });
    const lead = (await listLeads(boss, {})).rows.find((l) => l.email === "karim@shop.test")!;
    expect(lead).toMatchObject({ name: "Price list please", source: "email", kind: "lead", contact_name: "Karim", owner_id: boss.userId });
  });
});

describe("the private address", () => {
  it("is refused when wrong, switched off, renewed or deleted, and every message is logged", async () => {
    expect(await receiveInbound(`${ticketToken}x`, { from: "a@x.test", subject: "x", text: "x" })).toBeNull();
    expect(await receiveInbound("junk", { from: "a@x.test", subject: "x", text: "x" })).toBeNull();
    const support = (await listAliases(boss)).find((a) => a.name === "Support")!;
    expect(support.received).toBeGreaterThan(4);
    await setAliasActive(boss, support.id, false);
    expect(await receiveInbound(ticketToken, { from: "a@x.test", subject: "x", text: "x" })).toBeNull();
    await setAliasActive(boss, support.id, true);
    const fresh = await renewAlias(boss, support.id);
    expect(await receiveInbound(ticketToken, { from: "a@x.test", subject: "x", text: "x" })).toBeNull();
    expect(await receiveInbound(fresh.token, { from: "new@x.test", subject: "With the new address", text: "x" })).toMatchObject({ outcome: "created" });
    const log = await listInbound(boss, 50);
    expect(log.some((l) => l.outcome === "replied")).toBe(true);
    expect(log.some((l) => l.outcome === "ignored")).toBe(true);
    await expect(listInbound(nobody)).rejects.toBeInstanceOf(ForbiddenError);
    await deleteAlias(boss, support.id);
    expect(await receiveInbound(fresh.token, { from: "a@x.test", subject: "x", text: "x" })).toBeNull();
  });
});
