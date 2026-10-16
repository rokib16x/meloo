import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDocument } from "../modules/documents/service";
import { cancelSignRequest, createSignRequest, declineAsSigner, fileForSigner, getSignRequest, listSignRequests, signAsSigner, viewForSigner } from "../modules/sign/service";
import { attachFile } from "../src/platform/files/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, ann: Ctx, bob: Ctx, nobody: Ctx, doc: string;
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const linkOf = async (email: string) => {
  const m = (await withTenant(t, async (tx) => (await tx.query("SELECT body FROM outbox WHERE to_email = $1 AND subject LIKE 'Please sign%' ORDER BY created_at DESC LIMIT 1", [email])).rows))[0];
  return /\/g\/(\S+)/.exec(m.body)![1]!;
};

beforeAll(async () => {
  await freshDb();
  t = await newTenant("sign");
  await installModules(t, catalogue, ["sign"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Sign Manager", "Documents Manager"].map(id));
  ann = await newUser(t, "ann");
  bob = await newUser(t, "bob");
  nobody = await newUser(t, "nobody");
  await setUserRoles(boss, ann.userId, [id("Sign Member"), id("Documents User")]);
  await setUserRoles(boss, bob.userId, [id("Sign Member")]);
  doc = (await createDocument(ann, { name: "Lease" })).id;
});
afterAll(closePools);

describe("signing a document", () => {
  let reqId: string, annLink: string, caraLink: string;
  it("pins the newest file with its fingerprint and emails each signer a private link", async () => {
    await expect(createSignRequest(ann, { documentId: doc, title: "Lease", signers: [{ name: "Ali", email: "ali@example.test" }] }, "https://erp.test")).rejects.toThrow(/Attach the file/);
    await attachFile(ann, catalogue, { entity: "documents.document", recordId: doc, name: "lease-v1.txt", data: Buffer.from("version one") });
    await attachFile(ann, catalogue, { entity: "documents.document", recordId: doc, name: "lease-v2.txt", data: Buffer.from("version two") });
    const r = await createSignRequest(ann, { documentId: doc, title: "Lease agreement", message: "Please sign by Friday.", signers: [{ name: "Ali Khan", email: "Ali@Example.test" }, { name: "Cara Dev", email: "cara@example.test" }] }, "https://erp.test/");
    reqId = r.id;
    expect(r.number).toBe("SG-00001");
    const full = await getSignRequest(ann, reqId);
    expect(full).toMatchObject({ status: "pending", file_name: "lease-v2.txt", file_sha256: createHash("sha256").update("version two").digest("hex") });
    expect(full.signers.map((s) => [s.email, s.status])).toEqual([["ali@example.test", "pending"], ["cara@example.test", "pending"]]);
    annLink = await linkOf("ali@example.test");
    caraLink = await linkOf("cara@example.test");
    expect(annLink.startsWith(`${t}.`)).toBe(true);
    await attachFile(ann, catalogue, { entity: "documents.document", recordId: doc, name: "lease-v3.txt", data: Buffer.from("version three") }); // a later upload does not change what is signed
    expect((await fileForSigner(annLink))!.data.toString()).toBe("version two");
  });

  it("lets a signer read, type their name, draw, and agree; the last signature completes the request", async () => {
    expect(await viewForSigner(annLink)).toMatchObject({ title: "Lease agreement", signer_name: "Ali Khan", status: "pending", request_status: "pending" });
    await expect(signAsSigner(annLink, { typedName: "A", agree: true, from: "x" })).rejects.toThrow(/full name/);
    await expect(signAsSigner(annLink, { typedName: "Ali Khan", agree: false as unknown as true, from: "x" })).rejects.toThrow(/Tick the box/);
    await expect(signAsSigner(annLink, { typedName: "Ali Khan", agree: true, signaturePng: "data:text/html;base64,AAAA", from: "x" })).rejects.toThrow(/couldn't be read/);
    await signAsSigner(annLink, { typedName: "Ali Khan", agree: true, signaturePng: PNG, from: "203.0.113.5" });
    await expect(signAsSigner(annLink, { typedName: "Ali Khan", agree: true, from: "x" })).rejects.toThrow(/already responded/);
    expect((await getSignRequest(ann, reqId)).status).toBe("pending");
    await signAsSigner(caraLink, { typedName: "Cara Dev", agree: true, from: "198.51.100.7" });
    const done = await getSignRequest(ann, reqId);
    expect(done.status).toBe("completed");
    expect(done.signers.find((s) => s.email === "ali@example.test")).toMatchObject({ status: "signed", signed_name: "Ali Khan", signature_png: PNG, signed_from: "203.0.113.5" });
    const mail = await withTenant(t, async (tx) => (await tx.query("SELECT subject FROM outbox WHERE subject LIKE 'Signed by everyone%'")).rows);
    expect(mail).toHaveLength(1);
    await expect(signAsSigner(caraLink, { typedName: "Cara Dev", agree: true, from: "x" })).rejects.toThrow(/no longer open|already responded/);
  });

  it("can be declined or cancelled, and shows nothing for wrong links", async () => {
    const r = await createSignRequest(ann, { documentId: doc, title: "Second", signers: [{ name: "Dan", email: "dan@example.test" }, { name: "Eve", email: "eve@example.test" }] }, "https://erp.test");
    const dan = await linkOf("dan@example.test");
    await declineAsSigner(dan, "Terms are wrong");
    await expect(declineAsSigner(dan, "again")).rejects.toThrow(/already responded/);
    const got = await getSignRequest(ann, r.id);
    expect(got.signers.find((s) => s.email === "dan@example.test")).toMatchObject({ status: "declined", decline_reason: "Terms are wrong" });
    expect(got.status).toBe("pending");
    await cancelSignRequest(ann, r.id);
    await expect(signAsSigner(await linkOf("eve@example.test"), { typedName: "Eve Ng", agree: true, from: "x" })).rejects.toThrow(/no longer open/);
    expect(await viewForSigner("nonsense")).toBeNull();
    expect(await viewForSigner(`${t}.wrong`)).toBeNull();
    expect(await fileForSigner(`${t}.wrong`)).toBeNull();
    await expect(signAsSigner(`${t}.wrong`, { typedName: "Zed Zed", agree: true, from: "x" })).rejects.toThrow(/isn't valid/);
    await expect(cancelSignRequest(ann, reqId)).rejects.toThrow(/still waiting/);
  });

  it("shows members their own requests, managers all, and refuses outsiders and bad requests", async () => {
    expect((await listSignRequests(ann)).length).toBe(2);
    expect(await listSignRequests(bob)).toEqual([]);
    expect((await listSignRequests(boss)).length).toBe(2);
    await expect(listSignRequests(nobody)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createSignRequest(nobody, { documentId: doc, title: "Mine", signers: [{ name: "X Y", email: "x@example.test" }] }, "https://erp.test")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createSignRequest(ann, { documentId: doc, title: "Dup", signers: [{ name: "A B", email: "same@example.test" }, { name: "C D", email: "SAME@example.test" }] }, "https://erp.test")).rejects.toThrow(/different email/);
    await expect(createSignRequest(ann, { documentId: doc, title: "None", signers: [] }, "https://erp.test")).rejects.toThrow(/at least one signer/);
  });
});
