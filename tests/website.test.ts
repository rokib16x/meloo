import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deletePage, deletePost, getSettings, listMessages, listPages, listPosts, markMessageHandled, publicHome, publicPage, publicPost, publicPosts, publicSite, savePage, savePost, saveSettings, sendContactMessage, slugify } from "../modules/website/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, editor: Ctx, nobody: Ctx;
beforeAll(async () => {
  await freshDb();
  t = await newTenant("web");
  await installModules(t, catalogue, ["website"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Website Manager"].map(id));
  editor = await newUser(t, "ed");
  nobody = await newUser(t, "nobody");
  await setUserRoles(boss, editor.userId, [id("Website Editor")]);
});
afterAll(closePools);

describe("web addresses", () => {
  it("are made from titles", () => {
    expect(slugify("About Us — Our Story!")).toBe("about-us-our-story");
    expect(slugify("  Café  Menu ")).toBe("cafe-menu");
    expect(slugify("!!!")).toBe("");
  });
});

describe("the site", () => {
  it("shows nothing until it is switched on by a manager, then only what is published", async () => {
    expect(await publicSite(t)).toBeNull();
    expect(await publicSite(null)).toBeNull();
    const about = await savePage(editor, { title: "About us", body: "# Who we are\nA small bakery.", isPublished: true, inMenu: true, seq: 10 });
    await savePage(editor, { title: "Secret plans", body: "x", isPublished: false });
    expect(about.slug).toBe("about-us");
    expect(await publicPage(t, "about-us")).toBeNull(); // site not live
    await expect(saveSettings(editor, { siteTitle: "Demo Bakery", isLive: true })).rejects.toBeInstanceOf(ForbiddenError);
    await saveSettings(boss, { siteTitle: "Demo Bakery", contactEmail: "hello@bakery.test", isLive: true });
    expect(await getSettings(editor)).toEqual({ site_title: "Demo Bakery", contact_email: "hello@bakery.test", is_live: true, contact_destination: "lead" });
    expect(await publicSite(t)).toEqual({ tenantId: t, title: "Demo Bakery", menu: [{ slug: "about-us", title: "About us" }] });
    expect(await publicPage(t, "about-us")).toMatchObject({ title: "About us" });
    expect(await publicPage(t, "secret-plans")).toBeNull();
    expect(await publicHome(t)).toMatchObject({ slug: "about-us" });
    await saveSettings(boss, { siteTitle: "Demo Bakery", isLive: false });
    expect(await publicSite(t)).toBeNull();
    await saveSettings(boss, { siteTitle: "Demo Bakery", contactEmail: "hello@bakery.test", isLive: true });
  });

  it("refuses duplicate or reserved web addresses and bad settings", async () => {
    await expect(savePage(editor, { title: "About us" })).rejects.toThrow(/already uses/);
    await expect(savePage(editor, { title: "Blog" })).rejects.toThrow(/used by the site itself/);
    await expect(savePage(editor, { title: "???" })).rejects.toThrow(/letters or digits/);
    await expect(saveSettings(boss, { siteTitle: " ", isLive: true })).rejects.toThrow(/name/);
    await expect(saveSettings(boss, { siteTitle: "x", contactEmail: "nope", isLive: true })).rejects.toThrow(/valid email/);
  });

  it("publishes blog posts by day, keeps drafts hidden, and lists newest first", async () => {
    const draft = await savePost(editor, { title: "Opening soon", summary: "Coming", body: "Soon." });
    expect(draft.published_at).toBeNull();
    expect(await publicPost(t, "opening-soon")).toBeNull();
    const live = await savePost(editor, { id: draft.id, title: "Opening soon", body: "We open next week.", publish: true });
    expect(live.published_at).not.toBeNull();
    const again = await savePost(editor, { id: draft.id, title: "Opening soon", body: "We open next week.", publish: true });
    expect(again.published_at).toBe(live.published_at); // the date is kept
    await savePost(editor, { title: "Eid hours", publish: true });
    expect((await publicPosts(t)).map((p) => p.slug)).toEqual(["eid-hours", "opening-soon"]);
    expect(await publicPost(t, "opening-soon")).toMatchObject({ title: "Opening soon", author: "ed" });
    await savePost(editor, { id: draft.id, title: "Opening soon", publish: false });
    expect(await publicPost(t, "opening-soon")).toBeNull();
    expect((await listPosts(editor)).length).toBe(2);
    await expect(deletePost(editor, draft.id)).rejects.toBeInstanceOf(ForbiddenError);
    await deletePost(boss, draft.id);
  });

  it("keeps contact messages and emails them to the contact address", async () => {
    await sendContactMessage(t, { name: "Nadia", email: "nadia@example.test", message: "Do you do weddings?" });
    await expect(sendContactMessage(t, { name: "", email: "x@example.test", message: "hi" })).rejects.toThrow(/name/);
    await expect(sendContactMessage(t, { name: "Z", email: "bad", message: "hi" })).rejects.toThrow(/valid email/);
    await expect(sendContactMessage(t, { name: "Z", email: "z@example.test", message: "  " })).rejects.toThrow(/message/);
    const m = await listMessages(editor);
    expect(m.map((x) => [x.name, x.handled_at])).toEqual([["Nadia", null]]);
    const mail = await withTenant(t, async (tx) => (await tx.query("SELECT to_email, body FROM outbox WHERE subject LIKE 'Message from%'")).rows);
    expect(mail).toHaveLength(1);
    expect(mail[0].to_email).toBe("hello@bakery.test");
    expect(mail[0].body).toContain("Do you do weddings?");
    await markMessageHandled(editor, m[0]!.id, true);
    expect((await listMessages(editor))[0]!.handled_at).not.toBeNull();
    await saveSettings(boss, { siteTitle: "Demo Bakery", isLive: false });
    await expect(sendContactMessage(t, { name: "Z", email: "z@example.test", message: "hi" })).rejects.toThrow(/isn't available/);
  });

  it("deletes pages only for managers and refuses people without the app", async () => {
    const [p] = await listPages(editor);
    await expect(deletePage(editor, p!.id)).rejects.toBeInstanceOf(ForbiddenError);
    await deletePage(boss, p!.id);
    await expect(listPages(nobody)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
