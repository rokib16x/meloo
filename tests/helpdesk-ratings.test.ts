import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { ratingSummary, submitRating, ticketRating, viewRating } from "../modules/helpdesk/ratings";
import { closeTicket, createTicket, moveTicket, reopenTicket } from "../modules/helpdesk/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, agent: Ctx, nobody: Ctx, customer: string;
const tokenFor = async (subjectLike: string) => {
  const mail = await withTenant(t, async (tx) => (await tx.query("SELECT body FROM outbox WHERE subject LIKE $1 ORDER BY created_at DESC LIMIT 1", [`%${subjectLike}%`])).rows[0]);
  return (mail?.body as string | undefined)?.match(/\/rate\/(\S+)/)?.[1];
};

beforeAll(async () => {
  await freshDb();
  t = await newTenant("rating");
  await installModules(t, catalogue, ["helpdesk"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Helpdesk Manager", "Contacts Manager"].map(id));
  agent = await newUser(t, "ann");
  await setUserRoles(boss, agent.userId, [id("Helpdesk Agent")]);
  nobody = await newUser(t, "nobody");
  customer = (await createParty(boss, { name: "Star Kebab", isCustomer: true, email: "owner@starkebab.test" })).id;
});
afterAll(closePools);

describe("customer ratings", () => {
  it("are asked for when a ticket is closed, by email with a private link", async () => {
    const tk = await createTicket(agent, { subject: "Printer jams", customerId: customer, assigneeId: agent.userId });
    expect(await ticketRating(agent, tk.id)).toBeNull();
    await closeTicket(agent, tk.id);
    expect(await ticketRating(agent, tk.id)).toMatchObject({ stars: null, requested: true });
    const mail = await withTenant(t, async (tx) => (await tx.query("SELECT to_email, subject FROM outbox WHERE subject LIKE '%Printer jams%'")).rows);
    expect(mail).toEqual([{ to_email: "owner@starkebab.test", subject: expect.stringContaining("How did we do?") }]);
    const token = await tokenFor("Printer jams");
    expect(await viewRating(token!)).toMatchObject({ subject: "Printer jams", stars: null });
  });

  it("are given once with 1 to 5 stars, and a wrong link or number is refused", async () => {
    const token = (await tokenFor("Printer jams"))!;
    await expect(submitRating(token, { stars: 0 })).rejects.toBeInstanceOf(UserError);
    await expect(submitRating(token, { stars: 6 })).rejects.toBeInstanceOf(UserError);
    await expect(submitRating(`${token}x`, { stars: 5 })).rejects.toThrow("isn't valid");
    await expect(submitRating("junk", { stars: 5 })).rejects.toThrow("isn't valid");
    await submitRating(token, { stars: 5, comment: "Quick and kind." });
    await expect(submitRating(token, { stars: 1 })).rejects.toThrow("already rated");
    expect(await viewRating(token)).toMatchObject({ stars: 5 });
    expect(await ticketRating(agent, (await withTenant(t, async (tx) => (await tx.query("SELECT id FROM helpdesk_ticket WHERE subject = 'Printer jams'")).rows[0].id as string)))).toMatchObject({ stars: 5, comment: "Quick and kind." });
  });

  it("ask only once per ticket, even if it is reopened and closed again, and need no email address", async () => {
    const tk = await createTicket(agent, { subject: "Wifi down", customerId: customer });
    await closeTicket(agent, tk.id);
    await reopenTicket(agent, tk.id);
    await closeTicket(agent, tk.id);
    expect(await withTenant(t, async (tx) => (await tx.query("SELECT 1 FROM outbox WHERE subject LIKE '%Wifi down%'")).rowCount)).toBe(1);
    const anon = await createTicket(agent, { subject: "Walk-in question" });
    await closeTicket(agent, anon.id);
    expect(await ticketRating(agent, anon.id)).toMatchObject({ requested: true });
    expect(await withTenant(t, async (tx) => (await tx.query("SELECT 1 FROM outbox WHERE subject LIKE '%Walk-in%'")).rowCount)).toBe(0);
  });

  it("add up per agent and per team, and only for people who can see tickets", async () => {
    const wifi = (await tokenFor("Wifi down"))!;
    await submitRating(wifi, { stars: 2, comment: "Slow." });
    const rows = await ratingSummary(boss, { by: "team" });
    expect(rows).toEqual([expect.objectContaining({ ratings: 2, average: "3.50", good_pct: "50", bad: 1 })]);
    expect((await ratingSummary(boss, { by: "agent", days: 30 }))[0]).toMatchObject({ ratings: 1 });
    await expect(ratingSummary(nobody, { by: "team" })).rejects.toThrow();
    await expect(ticketRating(nobody, "00000000-0000-0000-0000-000000000000")).rejects.toThrow();
  });

  it("move a ticket between non-closing stages without asking", async () => {
    const tk = await createTicket(agent, { subject: "Just moving" });
    const stages = await withTenant(t, async (tx) => (await tx.query("SELECT id FROM helpdesk_stage WHERE NOT is_closing ORDER BY seq")).rows.map((r) => r.id as string));
    await moveTicket(agent, tk.id, stages[1]!);
    expect(await ticketRating(agent, tk.id)).toBeNull();
  });
});
