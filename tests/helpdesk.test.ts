import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import {
  assignTicket, closeTicket, createTicket, deleteStage, deleteTicket, getTicket, listSlas, listStages, listTeams, listTickets, moveTicket, reopenTicket, respondToTicket, saveSla, saveStage, saveTeam, teamStats, updateTicket,
} from "../modules/helpdesk/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, mgr: Ctx, ann: Ctx, bob: Ctx, reader: Ctx, nobody: Ctx, team: string, customer: string;
const hoursFrom = (iso: string, h: number) => Math.round((new Date(iso).getTime() + h * 3600_000) / 1000);
const secs = (iso: string | null) => Math.round(new Date(iso!).getTime() / 1000);

beforeAll(async () => {
  await freshDb();
  t = await newTenant("hd");
  await installModules(t, catalogue, ["helpdesk"]);
  mgr = await newUser(t, "mia", "Owner");
  const roles = await listRoles(mgr);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(mgr, mgr.userId, ["Owner", "Helpdesk Manager", "Contacts Manager"].map(id));
  ann = await newUser(t, "ann");
  bob = await newUser(t, "bob");
  reader = await newUser(t, "rae");
  nobody = await newUser(t, "nobody");
  await setUserRoles(mgr, ann.userId, [id("Helpdesk Agent")]);
  await setUserRoles(mgr, bob.userId, [id("Helpdesk Agent")]);
  await setUserRoles(mgr, reader.userId, [id("Helpdesk Reader")]);
  team = (await listTeams(mgr))[0]!.id;
  customer = (await createParty(mgr, { name: "Star Kebab", isCustomer: true, email: "star@example.test" })).id;
});
afterAll(closePools);

describe("setup", () => {
  it("comes with stages and a team, and only managers change them", async () => {
    expect((await listStages(ann)).map((s) => [s.name, s.is_closing])).toEqual([["New", false], ["In progress", false], ["On hold", false], ["Solved", true], ["Cancelled", true]]);
    expect((await listTeams(ann))[0]!.name).toBe("Customer care");
    await expect(saveStage(ann, { name: "Sneaky" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveTeam(ann, { name: "Nope" })).rejects.toBeInstanceOf(ForbiddenError);
    const colored = await saveStage(mgr, { name: "Colourful", color: "ok" });
    expect(colored.color).toBe("ok");
    expect((await listStages(mgr)).find((x) => x.id === colored.id)?.color).toBe("ok");
    await expect(saveStage(mgr, { id: colored.id, name: "Colourful", color: "pink" })).rejects.toThrow();
    expect((await saveStage(mgr, { id: colored.id, name: "Colourful", color: "" })).color).toBeNull();
    await deleteStage(mgr, colored.id);
    const s = await saveStage(mgr, { name: "Waiting for customer" });
    await deleteStage(mgr, s.id);
  });

  it("holds service levels: a promise to answer and a promise to solve", async () => {
    await expect(saveSla(mgr, { name: "Bad", kind: "resolution", targetHours: "0" })).rejects.toBeInstanceOf(UserError);
    await saveSla(mgr, { name: "First answer in 4 hours", kind: "first_response", targetHours: 4 });
    await saveSla(mgr, { name: "Solved in 48 hours", kind: "resolution", targetHours: 48 });
    await saveSla(mgr, { name: "Urgent: answer in 1 hour", kind: "first_response", targetHours: 1, minPriority: 3 });
    expect((await listSlas(ann)).length).toBe(3);
  });
});

describe("tickets", () => {
  let ticket: string;
  it("start in the first stage with the promised times counted from when they were opened", async () => {
    const tk = await createTicket(ann, { subject: "Printer jams", description: "Every morning", customerId: customer, priority: 1 });
    ticket = tk.id;
    expect(tk).toMatchObject({ number: "TK-00001", priority: 1, assignee_id: null, channel: "manual" });
    expect(secs(tk.first_response_due)).toBe(hoursFrom(tk.created_at, 4));
    expect(secs(tk.resolution_due)).toBe(hoursFrom(tk.created_at, 48));
    const urgent = await createTicket(ann, { subject: "Shop is down", priority: 3 });
    expect(secs(urgent.first_response_due)).toBe(hoursFrom(urgent.created_at, 1)); // the tightest promise that applies
    await expect(createTicket(ann, { subject: "" })).rejects.toBeInstanceOf(UserError);
    await expect(createTicket(reader, { subject: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createTicket(nobody, { subject: "x" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("change the promise when the priority changes", async () => {
    const before = await getTicket(ann, ticket);
    const up = await updateTicket(ann, ticket, { priority: 3 });
    expect(secs(up.first_response_due)).toBe(hoursFrom(before.created_at, 1));
    await updateTicket(ann, ticket, { priority: 1 });
  });

  it("show where each promise stands", async () => {
    const row = await getTicket(ann, ticket);
    expect(row).toMatchObject({ response_status: "ok", resolution_status: "ok", team_name: "Customer care", stage_name: "New", customer_name: "Star Kebab", is_closed: false });
    // Backdate the ticket: opened 5 hours ago, past the 4-hour first answer, inside the 48 hours.
    await withTenant(t, (tx) => tx.query("UPDATE helpdesk_ticket SET created_at = now() - interval '5 hours', first_response_due = now() - interval '1 hour', resolution_due = now() + interval '43 hours' WHERE id = $1", [ticket]));
    expect((await getTicket(ann, ticket)).response_status).toBe("failed");
    expect((await listTickets(ann, { slaFailing: true })).rows.map((r) => r.number)).toEqual(["TK-00001"]);
    await withTenant(t, (tx) => tx.query("UPDATE helpdesk_ticket SET first_response_due = now() + interval '20 minutes', created_at = now() - interval '3 hours 40 minutes' WHERE id = $1", [ticket]));
    expect((await getTicket(ann, ticket)).response_status).toBe("at_risk");
  });

  it("are answered by an agent, which stops the clock, takes the ticket and moves it on", async () => {
    await expect(respondToTicket(ann, ticket, "  ")).rejects.toBeInstanceOf(UserError);
    await expect(respondToTicket(reader, ticket, "hello")).rejects.toBeInstanceOf(ForbiddenError);
    const r = await respondToTicket(ann, ticket, "We are sending an engineer today.");
    expect(r.first_response_at).toBeTruthy();
    expect(r.assignee_id).toBe(ann.userId);
    const row = await getTicket(ann, ticket);
    expect(row).toMatchObject({ stage_name: "In progress", response_status: "met" });
    const second = await respondToTicket(bob, ticket, "Update: engineer is on the way.");
    expect(second.first_response_at).toEqual(r.first_response_at); // the first answer is the one that counts
    expect(second.assignee_id).toBe(ann.userId);
  });

  it("close with the time kept, reopen, and be marked met or missed", async () => {
    const closed = await closeTicket(ann, ticket);
    expect(closed.closed_at).toBeTruthy();
    expect(await getTicket(ann, ticket)).toMatchObject({ stage_name: "Solved", is_closed: true, resolution_status: "met" });
    const again = await reopenTicket(ann, ticket);
    expect(again.closed_at).toBeNull();
    expect((await getTicket(ann, ticket)).stage_name).toBe("In progress");
    await withTenant(t, (tx) => tx.query("UPDATE helpdesk_ticket SET resolution_due = now() - interval '1 hour' WHERE id = $1", [ticket]));
    await closeTicket(ann, ticket);
    expect((await getTicket(ann, ticket)).resolution_status).toBe("missed");
    await expect(moveTicket(ann, ticket, "00000000-0000-4000-8000-000000000000")).rejects.toBeInstanceOf(UserError);
  });

  it("are filtered by who has them, how urgent and whether they are open", async () => {
    expect((await listTickets(ann, { open: true })).total).toBe(1); // the urgent one
    expect((await listTickets(ann, { closed: true })).total).toBe(1);
    expect((await listTickets(ann, { unassigned: true })).rows.map((r) => r.subject)).toEqual(["Shop is down"]);
    expect((await listTickets(ann, { priority: 3, q: "shop" })).total).toBe(1);
    expect((await listTickets(ann, { mine: true })).rows.map((r) => r.subject)).toEqual(["Printer jams"]);
    await assignTicket(mgr, (await listTickets(ann, { unassigned: true })).rows[0]!.id, bob.userId);
    expect((await listTickets(bob, { mine: true })).total).toBe(1);
  });

  it("are counted per team, with the average first answer and the share of promises kept", async () => {
    const s = (await teamStats(ann))[0]!;
    expect(s).toMatchObject({ team_name: "Customer care", open: 1, urgent: 1, unassigned: 0 });
    expect(Number(s.avg_first_response_hours)).toBeGreaterThanOrEqual(0);
    expect(s.sla_hit_rate).not.toBeNull();
  });

  it("are deleted only by a manager", async () => {
    await expect(deleteTicket(ann, ticket)).rejects.toBeInstanceOf(ForbiddenError);
    await deleteTicket(mgr, ticket);
  });
});

describe("balanced assignment", () => {
  it("gives a new ticket to the team member with the fewest open ones", async () => {
    await saveTeam(mgr, { id: team, name: "Customer care", assignment: "balanced", memberIds: [ann.userId, bob.userId] });
    const a = await createTicket(mgr, { subject: "One" });
    const b = await createTicket(mgr, { subject: "Two" });
    const c = await createTicket(mgr, { subject: "Three" });
    expect([a, b, c].every((x) => x.assignee_id === ann.userId || x.assignee_id === bob.userId)).toBe(true);
    // Bob already had one open ticket, so Ann gets the first two and then they are level.
    expect((await listTickets(ann, { mine: true, open: true })).total).toBe(2);
    expect((await listTickets(bob, { mine: true, open: true })).total).toBe(2);
  });
});
