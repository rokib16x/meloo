import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { viewMessage, addFromContacts, addSubscribers, deleteCampaign, deleteList, getCampaign, listCampaigns, listLists, listSubscribers, recordOpen, removeSubscriber, saveCampaign, saveList, sendCampaign, unsubscribe, viewUnsubscribe } from "../modules/marketing/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, member: Ctx, nobody: Ctx;
beforeAll(async () => {
  await freshDb();
  t = await newTenant("mkt");
  await installModules(t, catalogue, ["marketing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Marketing Manager", "Contacts Manager"].map(id));
  member = await newUser(t, "mia");
  nobody = await newUser(t, "nobody");
  await setUserRoles(boss, member.userId, [id("Marketing Member")]);
});
afterAll(closePools);

describe("lists and subscribers", () => {
  it("take addresses by the line, skip bad ones and duplicates, and import contacts", async () => {
    const list = await saveList(member, { name: "Customers" });
    await expect(saveList(member, { name: "Customers" })).rejects.toThrow(/already used/);
    expect(await addSubscribers(member, list.id, "Ann@Example.test, Ann Rahman\nbob@example.test\nnot-an-email\nann@example.test")).toEqual({ added: 2, skipped: 1, already: 1 });
    await createParty(boss, { name: "Star Kebab", isCustomer: true, email: "star@example.test" });
    await createParty(boss, { name: "Frost", isSupplier: true, email: "frost@example.test" });
    expect(await addFromContacts(member, list.id, "customer")).toEqual({ added: 1 });
    expect((await listSubscribers(member, list.id)).map((s) => s.email)).toEqual(["ann@example.test", "bob@example.test", "star@example.test"]);
    expect((await listSubscribers(member, list.id))[0]!.name).toBe("Ann Rahman");
    expect((await listLists(member))[0]).toMatchObject({ subscribers: 3, unsubscribed: 0 });
    await expect(addSubscribers(member, list.id, "  ")).rejects.toThrow(/at least one/);
  });
});

describe("a campaign", () => {
  let campaign: string, list: string, link: string;
  it("is drafted by a member but sent only by a manager, once, to those still subscribed", async () => {
    list = (await listLists(member))[0]!.id;
    campaign = await saveCampaign(member, { name: "Eid offer", subject: "A gift for you", body: "Hello {name}, enjoy 10% off.", listId: list });
    await expect(sendCampaign(member, campaign, "https://erp.example.test")).rejects.toBeInstanceOf(ForbiddenError);
    const bob = (await listSubscribers(member, list)).find((s) => s.email === "bob@example.test")!;
    await removeSubscriber(member, bob.id);
    expect(await sendCampaign(boss, campaign, "https://erp.example.test/")).toEqual({ queued: 2 });
    const mail = await withTenant(t, async (tx) => (await tx.query("SELECT to_email, subject, body FROM outbox WHERE subject = 'A gift for you' ORDER BY to_email")).rows);
    expect(mail.map((m) => m.to_email)).toEqual(["ann@example.test", "star@example.test"]);
    expect(mail[0].body).toContain("Hello Ann Rahman, enjoy 10% off.");
    link = /\/m\/u\/(\S+)/.exec(mail[0].body)![1]!;
    expect(mail[0].body).toContain(`/m/v/${link}`);
    expect(link.startsWith(`${t}.`)).toBe(true);
    await expect(sendCampaign(boss, campaign, "https://x")).rejects.toThrow(/already sent/);
    await expect(saveCampaign(member, { id: campaign, name: "x", subject: "x", body: "x", listId: list })).rejects.toThrow(/can't be changed/);
    expect(await getCampaign(member, campaign)).toMatchObject({ status: "sent", sent: 2, opened: 0 });
  });

  it("counts a message opened once, and unsubscribes only when confirmed", async () => {
    await recordOpen(link);
    await recordOpen("garbage");
    expect((await getCampaign(member, campaign)).opened).toBe(1);
    expect(await viewMessage(link)).toEqual({ subject: "A gift for you", body: "Hello Ann Rahman, enjoy 10% off." });
    expect(await viewMessage("garbage")).toBeNull();
    expect((await getCampaign(member, campaign)).opened).toBe(1); // the same message opened again still counts once
    expect(await viewUnsubscribe(link)).toEqual({ list: "Customers", email: "ann@example.test", already: false });
    expect(await viewUnsubscribe("nope")).toBeNull();
    expect(await unsubscribe(link)).toBe(true);
    expect(await unsubscribe("nope")).toBe(false);
    expect((await viewUnsubscribe(link))!.already).toBe(true);
    expect((await listLists(member))[0]).toMatchObject({ subscribers: 1, unsubscribed: 1 });
    // Adding the address again does not switch mail back on.
    expect((await addSubscribers(member, list, "ann@example.test")).already).toBe(1);
    expect((await listSubscribers(member, list)).find((s) => s.email === "ann@example.test")!.unsubscribed_at).not.toBeNull();
  });

  it("keeps its list, refuses people without the app and is deleted only by a manager", async () => {
    await expect(deleteList(boss, list)).rejects.toThrow(/can't be deleted/);
    await expect(deleteCampaign(member, campaign)).rejects.toBeInstanceOf(ForbiddenError);
    await deleteCampaign(boss, campaign);
    expect(await listCampaigns(boss)).toEqual([]);
    await expect(listLists(nobody)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(sendCampaign(boss, "00000000-0000-4000-8000-000000000000", "x")).rejects.toThrow();
  });
});
