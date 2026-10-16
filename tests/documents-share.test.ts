import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDocument, trashDocument } from "../modules/documents/service";
import { downloadSharedDocument, listShares, revokeShare, shareDocument, viewSharedDocument } from "../modules/documents/share";
import { GET as downloadRoute } from "../src/app/api/share/[token]/route";
import { attachFile } from "../src/platform/files/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, user: Ctx, reader: Ctx;
const token = (path: string) => path.replace("/d/", "");

beforeAll(async () => {
  await freshDb();
  t = await newTenant("docshare");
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

describe("document share links", () => {
  it("let anyone with the link download the newest file, and count each download", async () => {
    const d = await createDocument(user, { name: "Price list" });
    await expect(shareDocument(user, d.id, { days: 7 })).rejects.toThrow(/Attach a file/);
    await attachFile(user, catalogue, { entity: "documents.document", recordId: d.id, name: "prices-v1.txt", data: Buffer.from("old prices") });
    await attachFile(user, catalogue, { entity: "documents.document", recordId: d.id, name: "prices-v2.txt", data: Buffer.from("new prices") });
    const { path } = await shareDocument(user, d.id, { days: 7 });
    expect(path).toMatch(new RegExp(`^/d/${t}\\.`));
    expect(await viewSharedDocument(token(path))).toMatchObject({ name: "Price list", file_name: "prices-v2.txt" });
    const f = await downloadSharedDocument(token(path));
    expect(f!.data.toString()).toBe("new prices");
    const res = await downloadRoute(new Request("http://x/api/share/x"), { params: Promise.resolve({ token: token(path) }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(/^attachment/);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await listShares(user, d.id))[0]).toMatchObject({ downloads: 2, live: true, created_by_name: "uma" });
  });

  it("stop at the download limit, at expiry, when revoked and when the document is trashed", async () => {
    const d = await createDocument(user, { name: "Contract" });
    await attachFile(user, catalogue, { entity: "documents.document", recordId: d.id, name: "c.txt", data: Buffer.from("terms") });
    const once = token((await shareDocument(user, d.id, { days: 3, maxDownloads: 1 })).path);
    expect(await downloadSharedDocument(once)).not.toBeNull();
    expect(await downloadSharedDocument(once)).toBeNull();
    expect(await viewSharedDocument(once)).toBeNull();

    const soon = token((await shareDocument(user, d.id, { days: 3 })).path);
    await withTenant(t, (tx) => tx.query("UPDATE doc_share SET expires_at = now() - interval '1 minute' WHERE token_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')", [soon.split(".")[1]]));
    expect(await downloadSharedDocument(soon)).toBeNull();

    const live = token((await shareDocument(user, d.id, { days: 3 })).path);
    expect(await viewSharedDocument(live)).not.toBeNull();
    const row = (await listShares(user, d.id)).find((s) => s.live)!;
    await revokeShare(user, row.id);
    expect(await viewSharedDocument(live)).toBeNull();

    const again = token((await shareDocument(user, d.id, { days: 3 })).path);
    await trashDocument(user, d.id);
    expect(await viewSharedDocument(again)).toBeNull();
    await expect(shareDocument(user, d.id, { days: 3 })).rejects.toThrow(/trash/);
  });

  it("answer wrong or malformed links the same way, and are made only by people who may share", async () => {
    expect(await viewSharedDocument("nonsense")).toBeNull();
    expect(await viewSharedDocument(`${t}.wrong`)).toBeNull();
    expect(await downloadSharedDocument(`${t}.wrong`)).toBeNull();
    const res = await downloadRoute(new Request("http://x/api/share/x"), { params: Promise.resolve({ token: `${t}.wrong` }) });
    expect(res.status).toBe(404);
    const d = await createDocument(user, { name: "Private" });
    await attachFile(user, catalogue, { entity: "documents.document", recordId: d.id, name: "p.txt", data: Buffer.from("x") });
    await expect(shareDocument(reader, d.id, { days: 3 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(shareDocument(user, d.id, { days: 0 })).rejects.toThrow(/at least one day/);
    await expect(shareDocument(user, d.id, { days: 365 })).rejects.toThrow(/at most 90/);
  });
});
