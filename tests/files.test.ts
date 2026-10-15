import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createParty } from "../modules/contacts/service";
import { attachFile, FileError, listFiles, purgeRemovedFiles, readFile, removeFile } from "../src/platform/files/service";
import { DiskStore, useFileStore } from "../src/platform/files/store";
import { contentMatches, sanitizeName } from "../src/platform/files/types";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let dir: string, t: string, other: string;
let boss: Ctx, reader: Ctx, nobody: Ctx, outsider: Ctx;
let party: string;
const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n");
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const attach = (c: Ctx, name: string, data: Buffer, entity = "contacts.party", recordId = party) => attachFile(c, catalogue, { entity, recordId, name, data });
const stored = async () => (await readdir(dir, { recursive: true })).filter((f) => !f.endsWith(t) && !f.endsWith(other));

beforeAll(async () => {
  await freshDb();
  dir = await mkdtemp(path.join(tmpdir(), "meloo-files-"));
  useFileStore(new DiskStore(dir));
  t = await newTenant("files");
  other = await newTenant("files-other");
  await installModules(t, catalogue, ["contacts"]);
  await installModules(other, catalogue, ["contacts"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, [id("Owner"), id("Contacts Manager")]);
  reader = await newUser(t, "rae");
  nobody = await newUser(t, "nick");
  await setUserRoles(boss, reader.userId, [id("Contacts Reader")]);
  outsider = await newUser(other, "olly", "Owner");
  party = (await createParty(boss, { name: "KFC", isCustomer: true })).id;
});
afterAll(async () => {
  useFileStore(undefined);
  await rm(dir, { recursive: true, force: true });
  await closePools();
});

describe("type and content checks", () => {
  it("knows what each type really looks like", () => {
    expect(contentMatches("pdf", PDF)).toBe(true);
    expect(contentMatches("png", PNG)).toBe(true);
    expect(contentMatches("pdf", PNG)).toBe(false);
    expect(contentMatches("png", Buffer.from("<html><script>alert(1)</script>"))).toBe(false);
    expect(contentMatches("txt", Buffer.from("héllo wörld"))).toBe(true);
    expect(contentMatches("txt", Buffer.from([0x4d, 0x5a, 0, 0]))).toBe(false); // a program
    expect(contentMatches("csv", Buffer.from([0xff, 0xfe, 0xfd]))).toBe(false); // not text
    expect(contentMatches("docx", Buffer.from([0x50, 0x4b, 0x03, 0x04, 0]))).toBe(true);
    expect(contentMatches("exe", Buffer.from("MZ"))).toBe(false);
  });
  it("cleans names so they can't reach other folders or hide characters", () => {
    expect(sanitizeName("../../etc/passwd.pdf")).toBe("passwd.pdf");
    expect(sanitizeName("C:\\Users\\ann\\bill.pdf")).toBe("bill.pdf");
    expect(sanitizeName("a\u0000b<c>.pdf")).toBe("abc.pdf");
    expect(sanitizeName("...hidden.txt")).toBe("hidden.txt");
    expect(sanitizeName("")).toBe("file");
  });
});

describe("attaching", () => {
  it("stores the bytes and lists the file with who added it", async () => {
    const f = await attach(boss, "Trade licence.pdf", PDF);
    expect(f).toMatchObject({ name: "Trade licence.pdf", mime: "application/pdf", size_bytes: PDF.length, uploader: "boss" });
    expect((await listFiles(reader, catalogue, "contacts.party", party)).map((x) => x.name)).toEqual(["Trade licence.pdf"]);
    expect((await readFile(reader, catalogue, f.id)).data.equals(PDF)).toBe(true);
    expect((await stored()).length).toBeGreaterThan(0);
  });

  it("refuses types that could run in a browser, renamed programs, empty and oversized files", async () => {
    const before = (await stored()).length;
    await expect(attach(boss, "page.html", Buffer.from("<html></html>"))).rejects.toThrow("can't be uploaded");
    await expect(attach(boss, "logo.svg", Buffer.from("<svg onload='alert(1)'/>"))).rejects.toThrow("can't be uploaded");
    await expect(attach(boss, "setup.exe", Buffer.from("MZ"))).rejects.toThrow("can't be uploaded");
    await expect(attach(boss, "invoice.pdf", Buffer.from("MZ\u0090\u0000program"))).rejects.toThrow("doesn't match");
    await expect(attach(boss, "empty.pdf", Buffer.alloc(0))).rejects.toThrow("empty");
    process.env.MELOO_MAX_UPLOAD_MB = "0.0001";
    await expect(attach(boss, "big.pdf", Buffer.concat([PDF, Buffer.alloc(500)]))).rejects.toThrow("too big");
    delete process.env.MELOO_MAX_UPLOAD_MB;
    expect((await stored()).length).toBe(before); // nothing was left behind
  });

  it("stops at the company's storage quota", async () => {
    process.env.MELOO_FILES_QUOTA_MB = "0.00005";
    await expect(attach(boss, "more.pdf", PDF)).rejects.toThrow("used all its file storage");
    delete process.env.MELOO_FILES_QUOTA_MB;
  });

  it("needs permission to change the record, and the record must exist", async () => {
    await expect(attach(reader, "a.pdf", PDF)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(attach(nobody, "a.pdf", PDF)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(attach(boss, "a.pdf", PDF, "contacts.party", "00000000-0000-4000-8000-000000000000")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(attach(boss, "a.pdf", PDF, "nope.thing")).rejects.toBeInstanceOf(FileError);
  });
});

describe("who can see a file", () => {
  let id: string;
  beforeAll(async () => { id = (await attach(boss, "Contract.pdf", PDF)).id; });

  it("only people who can read the record", async () => {
    await expect(listFiles(nobody, catalogue, "contacts.party", party)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(readFile(nobody, catalogue, id)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await readFile(reader, catalogue, id)).inline).toBe(true);
  });

  it("never across companies", async () => {
    await expect(readFile(outsider, catalogue, id)).rejects.toBeInstanceOf(FileError); // not even visible to say "forbidden"
    await expect(removeFile(outsider, catalogue, id)).rejects.toBeInstanceOf(FileError);
  });

  it("a file's type decides how it is shown: images and PDFs inline, the rest as downloads", async () => {
    const img = await attach(boss, "photo.png", PNG);
    expect((await readFile(boss, catalogue, img.id)).inline).toBe(true);
    const doc = await attach(boss, "notes.txt", Buffer.from("hello"));
    expect((await readFile(boss, catalogue, doc.id)).inline).toBe(false);
  });
});

describe("removing", () => {
  it("needs permission, hides the file at once, and the bytes go in the clean-up", async () => {
    const f = await attach(boss, "old.pdf", PDF);
    await expect(removeFile(reader, catalogue, f.id)).rejects.toBeInstanceOf(ForbiddenError);
    await removeFile(boss, catalogue, f.id);
    expect((await listFiles(boss, catalogue, "contacts.party", party)).some((x) => x.id === f.id)).toBe(false);
    await expect(readFile(boss, catalogue, f.id)).rejects.toBeInstanceOf(FileError);
    expect(await purgeRemovedFiles(t)).toBe(0); // too recent
    await withTenant(t, (tx) => tx.query("UPDATE file SET deleted_at = now() - interval '8 days' WHERE id = $1", [f.id]));
    const key = (await withTenant(t, (tx) => tx.query("SELECT storage_key FROM file WHERE id = $1", [f.id]))).rows[0].storage_key as string;
    expect(await purgeRemovedFiles(t)).toBe(1);
    await expect(new DiskStore(dir).get(key)).rejects.toThrow();
  });

  it("records who attached and removed what in the activity log", async () => {
    const log = (await withTenant(t, (tx) => tx.query("SELECT action FROM audit_log WHERE action LIKE 'file.%'"))).rows.map((r) => r.action);
    expect(log).toEqual(expect.arrayContaining(["file.attached", "file.removed"]));
  });
});

describe("virus scan hook", () => {
  it("refuses a file when the scan command fails, and allows it when it passes", async () => {
    try {
      process.env.MELOO_SCAN_COMMAND = "false";
      await expect(attach(boss, "a.pdf", PDF)).rejects.toThrow(/virus scan/);
      process.env.MELOO_SCAN_COMMAND = "true";
      expect((await attach(boss, "b.pdf", PDF)).name).toBe("b.pdf");
      process.env.MELOO_SCAN_COMMAND = "no-such-scanner-binary";
      await expect(attach(boss, "c.pdf", PDF)).rejects.toThrow(/virus scan/); // an unavailable scanner fails closed
    } finally {
      delete process.env.MELOO_SCAN_COMMAND;
    }
  });
});
