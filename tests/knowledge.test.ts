import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { articleTree, createArticle, deleteArticle, favouriteArticles, getArticle, parseBlocks, searchArticles, setPublished, toggleFavourite, updateArticle } from "../modules/knowledge/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, author: Ctx, reader: Ctx;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("kb");
  await installModules(t, catalogue, ["knowledge"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Knowledge Manager"].map(id));
  author = await newUser(t, "ada");
  reader = await newUser(t, "ravi");
  await setUserRoles(boss, author.userId, [id("Knowledge Author")]);
  await setUserRoles(boss, reader.userId, [id("Knowledge Reader")]);
});
afterAll(closePools);

describe("formatting", () => {
  it("turns text into headings, lists and paragraphs and nothing else", () => {
    expect(parseBlocks("# Opening\nWelcome to the shop.\nWe open at nine.\n\n- Keys\n- Alarm\n\n1. Lights\n2) Till\n\n## Closing\n<script>x</script>")).toEqual([
      { kind: "h2", text: "Opening" },
      { kind: "p", text: "Welcome to the shop. We open at nine." },
      { kind: "ul", items: ["Keys", "Alarm"] },
      { kind: "ol", items: ["Lights", "Till"] },
      { kind: "h3", text: "Closing" },
      { kind: "p", text: "<script>x</script>" },
    ]);
  });
});

describe("articles", () => {
  it("are drafts that only authors see until published", async () => {
    const guide = await createArticle(author, { title: "Shop guide", body: "# Welcome\nRead this first." });
    expect(guide.is_published).toBe(false);
    expect((await articleTree(reader)).map((n) => n.title)).toEqual([]);
    await expect(getArticle(reader, guide.id)).rejects.toBeInstanceOf(UserError);
    await setPublished(author, guide.id, true);
    expect((await articleTree(reader)).map((n) => n.title)).toEqual(["Shop guide"]);
    expect((await getArticle(reader, guide.id)).body).toContain("Read this first");
    await expect(createArticle(reader, { title: "Nope" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setPublished(reader, guide.id, false)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("nest in a tree, refuse loops, and a draft's published child is still reachable", async () => {
    const root = (await articleTree(author)).find((n) => n.title === "Shop guide")!;
    const child = await createArticle(author, { title: "Opening checklist", parentId: root.id, body: "- Keys\n- Alarm" });
    await expect(updateArticle(author, root.id, { parentId: child.id })).rejects.toThrow(/inside itself/);
    await setPublished(author, child.id, true);
    expect((await articleTree(author)).map((n) => [n.title, n.depth])).toEqual([["Shop guide", 0], ["Opening checklist", 1]]);
    await setPublished(author, root.id, false);
    expect((await articleTree(reader)).map((n) => [n.title, n.depth])).toEqual([["Opening checklist", 0]]);
    await setPublished(author, root.id, true);
    await expect(deleteArticle(boss, root.id)).rejects.toThrow(/sub-articles/);
  });

  it("are searched by title and text, within what the person may read", async () => {
    await createArticle(author, { title: "Secret plans", body: "pricing strategy" });
    expect((await searchArticles(author, "strategy")).map((x) => x.title)).toEqual(["Secret plans"]);
    expect(await searchArticles(reader, "strategy")).toEqual([]);
    expect((await searchArticles(reader, "checklist")).map((x) => x.title)).toEqual(["Opening checklist"]);
    expect((await searchArticles(reader, "alarm"))[0]!.snippet).toContain("Alarm");
  });

  it("can be favourited per person", async () => {
    const guide = (await articleTree(reader)).find((n) => n.title === "Shop guide")!;
    expect(await toggleFavourite(reader, guide.id)).toBe(true);
    expect((await favouriteArticles(reader)).map((x) => x.title)).toEqual(["Shop guide"]);
    expect(await favouriteArticles(author)).toEqual([]);
    expect(await toggleFavourite(reader, guide.id)).toBe(false);
  });

  it("are deleted by managers only", async () => {
    const a = await createArticle(author, { title: "Temporary" });
    await expect(deleteArticle(author, a.id)).rejects.toBeInstanceOf(ForbiddenError);
    await deleteArticle(boss, a.id);
  });
});

describe("articles over the API", () => {
  it("creates an article and publishes it", async () => {
    const { handle } = await import("../src/platform/api/http");
    const { createApiToken } = await import("../src/platform/api/tokens");
    const W = await createApiToken(boss, "w", "write");
    const call = async (method: string, path: string, body?: unknown) => {
      const [p] = path.split("?");
      const res = await handle(new Request(`http://x/api/v1/${path}`, { method, headers: { authorization: `Bearer ${W}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), p!.split("/"));
      return { status: res.status, json: await res.json() };
    };
    const made = await call("POST", "articles", { title: "Via API", body: "Hello" });
    expect(made.status).toBe(201);
    expect((await call("POST", `articles/${made.json.data.id}/publish`, {})).status).toBe(200);
    expect((await call("GET", `articles/${made.json.data.id}`)).json.data).toMatchObject({ isPublished: true });
  });
});
