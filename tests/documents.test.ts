import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDocument, deleteDocument, deleteFolder, documentTags, getDocument, getTrashDays, listDocuments, listFolders, purgeTrash, restoreDocument, saveFolder, setTrashDays, trashDocument, updateDocument } from "../modules/documents/service";
import { UserError } from "../src/platform/errors";
import { attachFile } from "../src/platform/files/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, user: Ctx, reader: Ctx;
const txt = (s: string) => Buffer.from(s);

beforeAll(async () => {
  await freshDb();
  t = await newTenant("docs");
  await installModules(t, catalogue, ["documents"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Documents Manager"].map(id));
  user = await newUser(t, "uma");
  reader = await newUser(t, "rita");
  await setUserRoles(boss, user.userId, [id("Documents User")]);
  await setUserRoles(boss, reader.userId, [id("Documents Reader")]);
});
afterAll(closePools);

describe("folders", () => {
  it("nest, refuse duplicates side by side and loops, and only go when empty", async () => {
    const hr = await saveFolder(boss, { name: "HR" });
    const sub = await saveFolder(boss, { name: "Contracts", parentId: hr.id });
    await expect(saveFolder(boss, { name: "hr" })).rejects.toThrow(/already/);
    await expect(saveFolder(boss, { id: hr.id, name: "HR", parentId: sub.id })).rejects.toThrow(/inside itself/);
    expect((await listFolders(boss)).map((f) => [f.path, f.depth])).toEqual([["HR", 0], ["HR / Contracts", 1]]);
    await expect(deleteFolder(boss, hr.id)).rejects.toThrow(/isn't empty/);
    await deleteFolder(boss, sub.id);
    await expect(saveFolder(user, { name: "Mine" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("documents", () => {
  it("hold files, show the latest and count versions, and are found by name, tag or file name", async () => {
    const folder = (await saveFolder(boss, { name: "Finance" })).id;
    const d = await createDocument(user, { name: "Lease 2026", folderId: folder, tags: "Legal, property, legal", description: "Office lease" });
    expect(d.tags).toEqual(["legal", "property"]);
    await attachFile(user, catalogue, { entity: "documents.document", recordId: d.id, name: "lease-v1.txt", data: txt("first") });
    await attachFile(user, catalogue, { entity: "documents.document", recordId: d.id, name: "lease-v2.txt", data: txt("second") });
    const got = await getDocument(reader, d.id);
    expect(got).toMatchObject({ file_name: "lease-v2.txt", versions: 2, folder_name: "Finance" });
    expect((await listDocuments(reader, { q: "lease-v1" })).total).toBe(1);
    expect((await listDocuments(reader, { tag: "LEGAL" })).total).toBe(1);
    expect((await listDocuments(reader, { folderId: folder })).total).toBe(1);
    expect((await listDocuments(reader, { folderId: "none" })).total).toBe(0);
    expect((await documentTags(reader)).map((x) => x.tag)).toEqual(["legal", "property"]);
    await expect(createDocument(reader, { name: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateDocument(reader, d.id, { name: "y" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createDocument(user, { name: " " })).rejects.toBeInstanceOf(UserError);
  });

  it("go to the trash, come back, and are deleted for good only from the trash by a manager", async () => {
    const d = await createDocument(user, { name: "Old memo" });
    await trashDocument(user, d.id);
    expect((await listDocuments(user, { q: "Old memo" })).total).toBe(0);
    expect((await listDocuments(user, { trashed: true })).rows.map((x) => x.name)).toContain("Old memo");
    await expect(updateDocument(user, d.id, { name: "Renamed" })).rejects.toThrow(/trash/);
    await restoreDocument(user, d.id);
    await expect(deleteDocument(boss, d.id)).rejects.toThrow(/trash first/);
    await trashDocument(user, d.id);
    await expect(deleteDocument(user, d.id)).rejects.toBeInstanceOf(ForbiddenError);
    await attachFile(user, catalogue, { entity: "documents.document", recordId: d.id, name: "memo.txt", data: txt("bye") }).catch(() => undefined);
    await deleteDocument(boss, d.id);
    expect((await listDocuments(boss, { trashed: true })).rows.some((x) => x.id === d.id)).toBe(false);
  });

  it("are purged after the trash delay", async () => {
    const d = await createDocument(user, { name: "Stale" });
    await trashDocument(user, d.id);
    expect(await purgeTrash(t)).toBe(0);
    await withTenant(t, (tx) => tx.query("UPDATE doc_document SET trashed_at = now() - interval '40 days' WHERE id = $1", [d.id]));
    expect(await getTrashDays(boss)).toBe(30);
    expect(await purgeTrash(t)).toBe(1);
    await setTrashDays(boss, 60);
    expect(await getTrashDays(boss)).toBe(60);
    await expect(setTrashDays(boss, 0)).rejects.toBeInstanceOf(UserError);
    await expect(setTrashDays(user, 10)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("documents over the API", () => {
  it("creates, tags and trashes one", async () => {
    const { handle } = await import("../src/platform/api/http");
    const { createApiToken } = await import("../src/platform/api/tokens");
    const W = await createApiToken(boss, "w", "write");
    const call = async (method: string, path: string, body?: unknown) => {
      const [p] = path.split("?");
      const res = await handle(new Request(`http://x/api/v1/${path}`, { method, headers: { authorization: `Bearer ${W}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), p!.split("/"));
      return { status: res.status, json: await res.json() };
    };
    const made = await call("POST", "documents", { name: "Via API", tags: ["A", "b"] });
    expect(made.status).toBe(201);
    expect((await call("POST", `documents/${made.json.data.id}/trash`, {})).status).toBe(200);
    const got = await call("GET", `documents/${made.json.data.id}`);
    expect(got.json.data).toMatchObject({ inTrash: true });
  });
});
