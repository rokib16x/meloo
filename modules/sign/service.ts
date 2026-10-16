import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { fileStore } from "@/platform/files/store";
import { queueMail } from "@/platform/mail/outbox";
import { assertCan, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const REQUEST = "sign.request";
const DOC = "documents.document";
const sha256 = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface Signer { id: string; name: string; email: string; status: "pending" | "signed" | "declined"; signed_at: string | null; signed_name: string | null; signature_png: string | null; signed_from: string | null; decline_reason: string | null }
export interface SignRequest { id: string; number: string; document_id: string; document_name: string; file_name: string; file_sha256: string; title: string; message: string | null; status: "pending" | "completed" | "cancelled"; created_by: string; created_by_name: string; created_at: string; completed_at: string | null; signers: Signer[] }

const input = z.object({
  documentId: z.string().uuid("Choose the document."),
  title: z.string().trim().min(1, "Give the request a title.").max(160),
  message: z.string().trim().max(2000).optional().transform((v) => v || null),
  signers: z.array(z.object({ name: z.string().trim().min(1, "Enter every signer's name.").max(120), email: z.string().trim().toLowerCase().max(200).refine((v) => EMAIL.test(v), "Enter a valid email address for every signer.") })).min(1, "Add at least one signer.").max(20),
});

/**
 * Ask people to sign a document. The document's newest file is pinned and fingerprinted, so what is signed is exactly what they were shown even if a newer
 * version is uploaded later. Each signer gets a private link by email. The person must be able to read the document.
 */
export async function createSignRequest(ctx: Ctx, raw: z.input<typeof input>, baseUrl: string): Promise<{ id: string; number: string }> {
  const d = check(input, raw, UserError);
  if (new Set(d.signers.map((s) => s.email)).size !== d.signers.length) throw new UserError("Each signer needs a different email address.");
  const base = baseUrl.replace(/\/+$/, "");
  const pinned = await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, REQUEST, "create");
    const doc = await getRow<{ name: string; trashed_at: string | null }>(tx, ctx, catalogue, DOC, d.documentId);
    if (doc.trashed_at) throw new UserError("A document in the trash can't be sent for signing.");
    const f = (await tx.query("SELECT id, name, storage_key FROM file WHERE entity = $1 AND record_id = $2 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1", [DOC, d.documentId])).rows[0] as { id: string; name: string; storage_key: string } | undefined;
    if (!f) throw new UserError("Attach the file to sign to the document first.");
    return f;
  });
  const hash = sha256(await fileStore().get(pinned.storage_key));
  return withTenant(ctx.tenantId, async (tx) => {
    const req = await insertRow<{ id: string; number: string }>(tx, ctx, catalogue, REQUEST, {
      number: await nextNumber(tx, ctx.tenantId, "sign.request", "SG"), document_id: d.documentId, file_id: pinned.id, file_sha256: hash, title: d.title, message: d.message ?? null, created_by: ctx.userId,
    });
    for (const s of d.signers) {
      const secret = randomBytes(24).toString("base64url");
      await tx.query("INSERT INTO sign_signer (tenant_id, request_id, name, email, token_hash) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, req.id, s.name, s.email, sha256(secret)]);
      await queueMail(tx, ctx.tenantId, { to: s.email, subject: `Please sign: ${d.title}`, text: `Hello ${s.name},\n\nYou are asked to sign "${d.title}".${d.message ? `\n\n${d.message}` : ""}\n\nOpen this private link to read and sign: ${base}/g/${ctx.tenantId}.${secret}\n` });
    }
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'sign.request',$3,$4,$5)", [ctx.tenantId, ctx.userId, REQUEST, req.id, JSON.stringify({ signers: d.signers.length, sha256: hash })]);
    return req;
  });
}

const SELECT = `SELECT r.id, r.number, r.document_id, d.name AS document_name, f.name AS file_name, r.file_sha256, r.title, r.message, r.status, r.created_by, u.name AS created_by_name, r.created_at::text, r.completed_at::text,
       COALESCE((SELECT json_agg(json_build_object('id', s.id, 'name', s.name, 'email', s.email, 'status', s.status, 'signed_at', s.signed_at, 'signed_name', s.signed_name, 'signature_png', s.signature_png, 'signed_from', s.signed_from, 'decline_reason', s.decline_reason) ORDER BY s.name) FROM sign_signer s WHERE s.request_id = r.id), '[]') AS signers
  FROM (SELECT * FROM sign_request WHERE __SCOPE__) r JOIN doc_document d ON d.id = r.document_id JOIN file f ON f.id = r.file_id JOIN app_user u ON u.id = r.created_by`;

export async function listSignRequests(ctx: Ctx): Promise<SignRequest[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, REQUEST, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, REQUEST, "read");
    return (await tx.query(`${SELECT.replace("__SCOPE__", scope.sql)} ORDER BY r.created_at DESC`, scope.params)).rows as SignRequest[];
  });
}

export async function getSignRequest(ctx: Ctx, id: string): Promise<SignRequest> {
  const r = (await listSignRequests(ctx)).find((x) => x.id === id);
  if (!r) throw new UserError("That request doesn't exist.");
  return r;
}

export async function cancelSignRequest(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const r = await getRow<{ status: string }>(tx, ctx, catalogue, REQUEST, id);
    if (r.status !== "pending") throw new UserError("Only a request that is still waiting can be cancelled.");
    await updateRow(tx, ctx, catalogue, REQUEST, id, { status: "cancelled" });
  });
}

// ---------------------------------------------------------------- signing (no sign-in)

function split(token: string): [string, string] | null {
  const [t, s] = token.split(".");
  return t && s && UUID.test(t) ? [t, s] : null;
}

export interface SignerView { company: string; title: string; message: string | null; document: string; file_name: string; file_sha256: string; signer_name: string; status: "pending" | "signed" | "declined"; request_status: "pending" | "completed" | "cancelled"; signed_at: string | null }

/** What a signer sees. The same "nothing" for a wrong link. A cancelled request still opens, but cannot be signed. */
export async function viewForSigner(token: string): Promise<SignerView | null> {
  const p = split(token);
  if (!p) return null;
  return withTenant(p[0], async (tx) => {
    const r = (await tx.query(
      `SELECT (SELECT name FROM tenant) AS company, q.title, q.message, d.name AS document, f.name AS file_name, q.file_sha256, s.name AS signer_name, s.status, q.status AS request_status, s.signed_at::text
         FROM sign_signer s JOIN sign_request q ON q.id = s.request_id JOIN doc_document d ON d.id = q.document_id JOIN file f ON f.id = q.file_id WHERE s.token_hash = $1`,
      [sha256(p[1])],
    )).rows[0];
    return (r as SignerView | undefined) ?? null;
  });
}

/** The pinned file for a signer to read. Nothing for a wrong link. */
export async function fileForSigner(token: string): Promise<{ name: string; mime: string; data: Buffer } | null> {
  const p = split(token);
  if (!p) return null;
  const f = await withTenant(p[0], async (tx) => (await tx.query("SELECT f.name, f.mime, f.storage_key FROM sign_signer s JOIN sign_request q ON q.id = s.request_id JOIN file f ON f.id = q.file_id WHERE s.token_hash = $1", [sha256(p[1])])).rows[0] as { name: string; mime: string; storage_key: string } | undefined);
  return f ? { name: f.name, mime: f.mime, data: await fileStore().get(f.storage_key) } : null;
}

const PNG = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

/**
 * A signer signs: they type their full name, may draw a signature, and say they agree. It is recorded with the time and where it came from.
 * When the last signer has signed the request is completed and the person who made it is emailed.
 */
export async function signAsSigner(token: string, input: { typedName: string; agree: boolean; signaturePng?: string; from: string }): Promise<void> {
  const d = check(z.object({ typedName: z.string().trim().min(2, "Type your full name to sign.").max(120), agree: z.literal(true, { message: "Tick the box to confirm you agree." }), signaturePng: z.string().max(200000).optional(), from: z.string().max(80) }), input, UserError);
  if (d.signaturePng && !PNG.test(d.signaturePng)) throw new UserError("That drawing couldn't be read. Clear it and draw again, or just type your name.");
  const p = split(token);
  if (!p) throw new UserError("This link isn't valid any more.");
  await withTenant(p[0], async (tx) => {
    const s = (await tx.query("SELECT s.id, s.status, s.request_id, q.status AS request_status, q.title, q.number, q.created_by FROM sign_signer s JOIN sign_request q ON q.id = s.request_id WHERE s.token_hash = $1 FOR UPDATE OF s", [sha256(p[1])])).rows[0];
    if (!s) throw new UserError("This link isn't valid any more.");
    if (s.request_status !== "pending") throw new UserError("This request is no longer open for signing.");
    if (s.status !== "pending") throw new UserError("You have already responded to this request.");
    await tx.query("UPDATE sign_signer SET status = 'signed', signed_at = now(), signed_name = $2, signature_png = $3, signed_from = $4 WHERE id = $1", [s.id, d.typedName, d.signaturePng ?? null, d.from]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,NULL,'sign.signed',$2,$3,$4)", [p[0], REQUEST, s.request_id, JSON.stringify({ name: d.typedName, from: d.from })]);
    const left = await tx.query("SELECT count(*)::int AS n FROM sign_signer WHERE request_id = $1 AND status <> 'signed'", [s.request_id]);
    if (left.rows[0].n === 0) {
      await tx.query("UPDATE sign_request SET status = 'completed', completed_at = now() WHERE id = $1", [s.request_id]);
      const who = (await tx.query("SELECT email, name FROM app_user WHERE id = $1 AND is_active", [s.created_by])).rows[0];
      if (who) await queueMail(tx, p[0], { to: who.email, subject: `Signed by everyone: ${s.title}`, text: `Hello ${who.name},\n\nEveryone has signed "${s.title}" (${s.number}). Open the request in Meloo to see who signed and when.\n` });
    }
  });
}

/** A signer says no. The request stays open for the others but can no longer complete; the person who made it is emailed. */
export async function declineAsSigner(token: string, reason: string): Promise<void> {
  const why = reason.trim().slice(0, 500);
  const p = split(token);
  if (!p) throw new UserError("This link isn't valid any more.");
  await withTenant(p[0], async (tx) => {
    const s = (await tx.query("SELECT s.id, s.status, s.name, s.request_id, q.status AS request_status, q.title, q.created_by FROM sign_signer s JOIN sign_request q ON q.id = s.request_id WHERE s.token_hash = $1 FOR UPDATE OF s", [sha256(p[1])])).rows[0];
    if (!s) throw new UserError("This link isn't valid any more.");
    if (s.request_status !== "pending") throw new UserError("This request is no longer open for signing.");
    if (s.status !== "pending") throw new UserError("You have already responded to this request.");
    await tx.query("UPDATE sign_signer SET status = 'declined', signed_at = now(), decline_reason = $2 WHERE id = $1", [s.id, why || null]);
    const who = (await tx.query("SELECT email, name FROM app_user WHERE id = $1 AND is_active", [s.created_by])).rows[0];
    if (who) await queueMail(tx, p[0], { to: who.email, subject: `Declined: ${s.title}`, text: `Hello ${who.name},\n\n${s.name} declined to sign "${s.title}".${why ? `\n\nReason: ${why}` : ""}\n` });
  });
}
