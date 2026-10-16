import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addToChannel, createChannel, joinChannel, leaveChannel, listChannels, openDirect, postMessage, readChannel, removeMessage, unreadTotal } from "../modules/discuss/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, ann: Ctx, bob: Ctx, carl: Ctx, nobody: Ctx;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("disc");
  boss = await newUser(t, "boss", "Owner");
  await installModules(t, catalogue, ["discuss"]);
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Discuss Manager"].map(id));
  ann = await newUser(t, "ann");
  bob = await newUser(t, "bob");
  carl = await newUser(t, "carl");
  nobody = await newUser(t, "nobody");
  for (const u of [ann, bob, carl]) await setUserRoles(boss, u.userId, [id("Discuss Member")]);
});
afterAll(closePools);

const names = async (c: Ctx) => (await listChannels(c)).map((x) => x.name);

describe("channels", () => {
  it("start with General, which people see and join themselves", async () => {
    const list = await listChannels(ann);
    expect(list.map((c) => [c.name, c.member])).toEqual([["General", false]]);
    await joinChannel(ann, list[0]!.id);
    expect((await listChannels(ann))[0]).toMatchObject({ member: true, members: 1 });
    await expect(listChannels(nobody)).rejects.toThrow();
  });

  it("are made by anyone, with unique names, and public ones can be joined by all", async () => {
    const id = await createChannel(ann, { name: "Kitchen" });
    await expect(createChannel(bob, { name: "kitchen" })).rejects.toBeInstanceOf(UserError);
    expect(await names(bob)).toContain("Kitchen");
    await joinChannel(bob, id);
    await expect(createChannel(ann, { name: "  " })).rejects.toBeInstanceOf(UserError);
  });

  it("keep private ones to their members", async () => {
    const id = await createChannel(ann, { name: "Salaries", isPrivate: true, memberIds: [bob.userId] });
    expect(await names(bob)).toContain("Salaries");
    expect(await names(carl)).not.toContain("Salaries");
    await expect(joinChannel(carl, id)).rejects.toThrow("isn't available");
    await expect(readChannel(carl, id)).rejects.toThrow("isn't available");
    await expect(postMessage(carl, id, "let me in")).rejects.toThrow("isn't available");
    await addToChannel(bob, id, carl.userId); // a member can bring someone in
    expect(await names(carl)).toContain("Salaries");
    await expect(addToChannel(nobody, id, nobody.userId)).rejects.toThrow();
  });
});

describe("messages", () => {
  it("are posted by members, read by anyone who can see the channel, and counted as unread for the others", async () => {
    const kitchen = (await listChannels(ann)).find((c) => c.name === "Kitchen")!.id;
    await postMessage(ann, kitchen, "Delivery at 9");
    await postMessage(ann, kitchen, "Bring the invoice");
    expect((await listChannels(bob)).find((c) => c.id === kitchen)!.unread).toBe(2);
    expect((await listChannels(ann)).find((c) => c.id === kitchen)!.unread).toBe(0); // your own words are read
    expect(await unreadTotal(bob)).toBeGreaterThanOrEqual(2);
    const r = await readChannel(bob, kitchen);
    expect(r.messages.map((m) => [m.author_name === "" ? "?" : m.mine ? "me" : "other", m.body])).toEqual([["other", "Delivery at 9"], ["other", "Bring the invoice"]]);
    expect(r.channel.unread).toBe(0);
    expect((await listChannels(bob)).find((c) => c.id === kitchen)!.unread).toBe(0);
    // Someone who has not joined can read a public channel but not write in it.
    expect((await readChannel(carl, kitchen)).messages).toHaveLength(2);
    await expect(postMessage(carl, kitchen, "hello")).rejects.toThrow("Join the channel");
  });

  it("refuse empty or very long text, and keep markup as plain text", async () => {
    const kitchen = (await listChannels(ann)).find((c) => c.name === "Kitchen")!.id;
    await expect(postMessage(ann, kitchen, "   ")).rejects.toBeInstanceOf(UserError);
    await expect(postMessage(ann, kitchen, "x".repeat(4001))).rejects.toThrow("too long");
    const m = await postMessage(ann, kitchen, "<b>bold?</b> & more");
    expect(m.body).toBe("<b>bold?</b> & more");
  });

  it("can be removed by a manager only", async () => {
    const kitchen = (await listChannels(ann)).find((c) => c.name === "Kitchen")!.id;
    const last = (await readChannel(ann, kitchen)).messages.at(-1)!;
    await expect(removeMessage(ann, last.id)).rejects.toThrow("Only a manager");
    await removeMessage(boss, last.id);
    expect((await readChannel(ann, kitchen)).messages.map((m) => m.id)).not.toContain(last.id);
  });
});

describe("direct messages", () => {
  it("are one conversation per pair, found again the next time, named after the other person", async () => {
    const a = await openDirect(ann, bob.userId);
    expect(await openDirect(bob, ann.userId)).toBe(a);
    expect(await openDirect(ann, bob.userId)).toBe(a);
    await postMessage(ann, a, "Lunch?");
    const forBob = (await listChannels(bob)).find((c) => c.id === a)!;
    expect(forBob).toMatchObject({ kind: "direct", unread: 1, members: 2 });
    expect(forBob.name).not.toBe("");
    expect(await names(carl)).not.toContain(forBob.name);
    await expect(readChannel(carl, a)).rejects.toThrow("isn't available");
    await expect(addToChannel(ann, a, carl.userId)).rejects.toThrow("stays between them");
    await expect(leaveChannel(ann, a)).rejects.toThrow("can't leave");
    expect(await openDirect(ann, ann.userId)).not.toBe(a); // a notes-to-self conversation
  });

  it("leaving a channel takes it off your list of joined ones", async () => {
    const kitchen = (await listChannels(bob)).find((c) => c.name === "Kitchen")!;
    await leaveChannel(bob, kitchen.id);
    expect((await listChannels(bob)).find((c) => c.id === kitchen.id)!.member).toBe(false);
  });
});
