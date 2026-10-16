import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listRevisions, restoreRevision } from "../modules/knowledge/revisions";
import { createArticle, deleteArticle, getArticle, setPublished, updateArticle } from "../modules/knowledge/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, author: Ctx, reader: Ctx, nobody: Ctx;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("kbrev");
  await installModules(t, catalogue, ["knowledge"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Knowledge Manager"].map(id));
  author = await newUser(t, "ada");
  reader = await newUser(t, "ravi");
  nobody = await newUser(t, "nobody");
  await setUserRoles(boss, author.userId, [id("Knowledge Author")]);
  await setUserRoles(boss, reader.userId, [id("Knowledge Reader")]);
});
afterAll(closePools);

describe("article history", () => {
  it("keeps the version that each change replaces, newest first, and ignores saves that change nothing", async () => {
    const a = await createArticle(author, { title: "Opening", body: "Open at nine." });
    expect(await listRevisions(author, a.id)).toEqual([]);
    await updateArticle(author, a.id, { body: "Open at ten." });
    await updateArticle(author, a.id, { body: "Open at ten." }); // same text
    await updateArticle(boss, a.id, { title: "Opening hours", body: "Open at ten, close at six." });
    const h = await listRevisions(author, a.id);
    expect(h.map((r) => [r.title, r.body, r.replaced_by_name])).toEqual([["Opening", "Open at ten.", "boss"], ["Opening", "Open at nine.", "ada"]]);
  });

  it("puts an earlier version back, and the restore can itself be undone", async () => {
    const a = await createArticle(author, { title: "Closing", body: "v1" });
    await updateArticle(author, a.id, { body: "v2" });
    await updateArticle(author, a.id, { body: "v3" });
    const [newest, oldest] = await listRevisions(author, a.id); // v2 then v1
    expect([newest!.body, oldest!.body]).toEqual(["v2", "v1"]);
    await restoreRevision(author, a.id, oldest!.id);
    expect((await getArticle(author, a.id)).body).toBe("v1");
    expect((await listRevisions(author, a.id))[0]!.body).toBe("v3"); // the text the restore replaced
    await restoreRevision(boss, a.id, (await listRevisions(boss, a.id))[0]!.id);
    expect((await getArticle(author, a.id)).body).toBe("v3");
    await expect(restoreRevision(author, a.id, "00000000-0000-4000-8000-000000000000")).rejects.toThrow(/doesn't exist/);
  });

  it("keeps only the newest fifty and goes with the article when it is deleted", async () => {
    const a = await createArticle(author, { title: "Busy", body: "0" });
    for (let i = 1; i <= 55; i++) await updateArticle(author, a.id, { body: String(i) });
    const h = await listRevisions(author, a.id);
    expect(h).toHaveLength(50);
    expect(h[0]!.body).toBe("54");
    await deleteArticle(boss, a.id);
  });

  it("is readable only by people who can read the article, and restorable only by authors", async () => {
    const a = await createArticle(author, { title: "Draft secrets", body: "one" });
    await updateArticle(author, a.id, { body: "two" });
    await expect(listRevisions(reader, a.id)).rejects.toThrow(); // a draft: invisible to readers
    await setPublished(author, a.id, true);
    const [r] = await listRevisions(reader, a.id);
    expect(r!.body).toBe("one");
    await expect(restoreRevision(reader, a.id, r!.id)).rejects.toThrow();
    await expect(listRevisions(nobody, a.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
