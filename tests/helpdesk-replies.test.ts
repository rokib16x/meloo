import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { cannedFor, deleteCanned, listCanned, mergeTickets, saveCanned } from "../modules/helpdesk/replies";
import { createTicket, getTicket, listTickets, respondToTicket, saveSla } from "../modules/helpdesk/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { timeline } from "../src/platform/records/chatter";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let mgr: Ctx, ann: Ctx, reader: Ctx, customer: string;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("hdreplies");
  await installModules(t, catalogue, ["helpdesk"]);
  mgr = await newUser(t, "mgr", "Owner");
  const roles = await listRoles(mgr);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(mgr, mgr.userId, ["Owner", "Helpdesk Manager", "Contacts Manager"].map(id));
  ann = await newUser(t, "ann");
  reader = await newUser(t, "rae");
  await setUserRoles(mgr, ann.userId, [id("Helpdesk Agent")]);
  await setUserRoles(mgr, reader.userId, [id("Helpdesk Reader")]);
  customer = (await createParty(mgr, { name: "Star Kebab", isCustomer: true })).id;
});
afterAll(closePools);

describe("saved replies", () => {
  it("are kept by managers and filled in with the ticket's details for an agent", async () => {
    await saveCanned(mgr, { name: "Reset password", body: "Hello {customer}, about {number} ({subject}): please reset your password. {agent}" });
    await expect(saveCanned(mgr, { name: "Reset password", body: "dup" })).rejects.toThrow(/already exists/);
    await expect(saveCanned(ann, { name: "Mine", body: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveCanned(mgr, { name: " ", body: "x" })).rejects.toThrow(/name/);
    const tk = await createTicket(ann, { subject: "Cannot log in", customerId: customer });
    const [r] = await cannedFor(ann, tk.id);
    expect(r!.text).toBe(`Hello Star Kebab, about ${tk.number} (Cannot log in): please reset your password. ann`);
    expect(await listCanned(reader)).toHaveLength(1);
    const c = (await listCanned(mgr))[0]!;
    await saveCanned(mgr, { id: c.id, name: c.name, body: c.body, isActive: false });
    expect(await listCanned(mgr)).toHaveLength(0);
    expect(await listCanned(mgr, true)).toHaveLength(1);
    await deleteCanned(mgr, c.id);
    expect(await listCanned(mgr, true)).toHaveLength(0);
  });
});

describe("merging tickets", () => {
  it("copies the conversation onto the kept ticket, closes the others and points them at it", async () => {
    await saveSla(mgr, { name: "Answer in 2 hours", kind: "first_response", targetHours: "2" });
    const a = await createTicket(ann, { subject: "Printer broken", customerId: customer, priority: 1 });
    const b = await createTicket(ann, { subject: "Printer still broken", priority: 3, customerEmail: "star@example.test" });
    await respondToTicket(ann, b.id, "We are looking into it.");
    await mergeTickets(ann, a.id, [b.id]);

    const merged = await getTicket(ann, b.id);
    expect(merged.is_closed).toBe(true);
    const keep = await getTicket(ann, a.id);
    expect(keep.priority).toBe(3);
    expect(keep.is_closed).toBe(false);
    const notesA = (await timeline(ann, catalogue, "helpdesk.ticket", a.id)).filter((x) => x.kind === "note").map((x) => x.text);
    expect(notesA).toContain(`[${b.number}] We are looking into it.`);
    expect(notesA.some((x) => x?.startsWith(`Merged: ${b.number}`))).toBe(true);
    const notesB = (await timeline(ann, catalogue, "helpdesk.ticket", b.id)).filter((x) => x.kind === "note").map((x) => x.text);
    expect(notesB).toContain(`Merged into ${a.number}`);
    const open = (await listTickets(ann, { open: true })).rows.map((r) => r.id);
    expect(open).toContain(a.id);
    expect(open).not.toContain(b.id);
  });

  it("refuse to merge closed tickets, a ticket into itself, or without the permission", async () => {
    const a = await createTicket(ann, { subject: "A" });
    const b = await createTicket(ann, { subject: "B" });
    await expect(mergeTickets(ann, a.id, [a.id])).rejects.toThrow(/at least one other/);
    await expect(mergeTickets(reader, a.id, [b.id])).rejects.toBeInstanceOf(ForbiddenError);
    await mergeTickets(ann, a.id, [b.id]);
    await expect(mergeTickets(ann, a.id, [b.id])).rejects.toThrow(/already closed/);
  });
});
