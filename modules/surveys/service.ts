import { randomBytes } from "node:crypto";
import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { check } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const SURVEY = "surveys.survey";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type QuestionKind = "text" | "choice" | "multi" | "rating";
export interface Survey { id: string; title: string; description: string | null; is_open: boolean; public_token: string; created_by: string; created_at: string }
export interface SurveyRow extends Survey { questions: number; responses: number }
export interface Question { id: string; seq: number; text: string; kind: QuestionKind; options: string[]; required: boolean }

// ---------------------------------------------------------------- surveys

const surveyInput = z.object({ title: z.string().trim().min(1, "Give the survey a title.").max(160), description: z.string().trim().max(2000).optional().transform((v) => v || null) });

export async function createSurvey(ctx: Ctx, raw: z.input<typeof surveyInput>): Promise<Survey> {
  const d = check(surveyInput, raw, UserError);
  return withTenant(ctx.tenantId, (tx) => insertRow<Survey>(tx, ctx, catalogue, SURVEY, { title: d.title, description: d.description ?? null, public_token: randomBytes(18).toString("base64url"), created_by: ctx.userId }));
}

export async function updateSurvey(ctx: Ctx, id: string, raw: z.input<typeof surveyInput>): Promise<Survey> {
  const d = check(surveyInput, raw, UserError);
  return withTenant(ctx.tenantId, (tx) => updateRow<Survey>(tx, ctx, catalogue, SURVEY, id, { title: d.title, description: d.description ?? null }));
}

/** Open a survey to answers, or close it. Opening needs at least one question. */
export async function setSurveyOpen(ctx: Ctx, id: string, open: boolean): Promise<Survey> {
  return withTenant(ctx.tenantId, async (tx) => {
    if (open) {
      const q = await tx.query("SELECT count(*)::int AS n FROM svy_question WHERE survey_id = $1", [id]);
      if (!q.rows[0].n) throw new UserError("Add at least one question before opening the survey.");
    }
    return updateRow<Survey>(tx, ctx, catalogue, SURVEY, id, { is_open: open });
  });
}

export const deleteSurvey = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, SURVEY, id));

export async function listSurveys(ctx: Ctx): Promise<SurveyRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SURVEY, "read");
    return (await tx.query(
      `SELECT s.id, s.title, s.description, s.is_open, s.public_token, s.created_by, s.created_at::text,
              (SELECT count(*)::int FROM svy_question q WHERE q.survey_id = s.id) AS questions, (SELECT count(*)::int FROM svy_response r WHERE r.survey_id = s.id) AS responses
         FROM svy_survey s ORDER BY s.created_at DESC`,
    )).rows as SurveyRow[];
  });
}

export async function getSurvey(ctx: Ctx, id: string): Promise<SurveyRow & { tenantId: string }> {
  const s = (await listSurveys(ctx)).find((x) => x.id === id);
  if (!s) throw new UserError("That survey doesn't exist.");
  return { ...s, tenantId: ctx.tenantId };
}

/** The address visitors use, without the host: /s/<company>.<secret>. */
export const publicPath = (tenantId: string, token: string): string => `/s/${tenantId}.${token}`;

// ---------------------------------------------------------------- questions

const questionInput = z.array(z.object({
  text: z.string().trim().min(1, "Write every question.").max(300),
  kind: z.enum(["text", "choice", "multi", "rating"], { message: "Choose the kind of answer for every question." }),
  options: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  required: z.boolean().optional(),
})).max(50);

export async function listQuestions(ctx: Ctx, surveyId: string): Promise<Question[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow(tx, ctx, catalogue, SURVEY, surveyId);
    return (await tx.query("SELECT id, seq, text, kind, options, required FROM svy_question WHERE survey_id = $1 ORDER BY seq", [surveyId])).rows as Question[];
  });
}

/** Replace a survey's questions, in the order given. Once someone has answered, the questions are fixed so the results keep their meaning. */
export async function saveQuestions(ctx: Ctx, surveyId: string, raw: z.input<typeof questionInput>): Promise<Question[]> {
  const qs = check(questionInput, raw, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await getRow(tx, ctx, catalogue, SURVEY, surveyId);
    await updateRow(tx, ctx, catalogue, SURVEY, surveyId, { is_open: (await getRow<Survey>(tx, ctx, catalogue, SURVEY, surveyId)).is_open });
    if ((await tx.query("SELECT 1 FROM svy_response WHERE survey_id = $1 LIMIT 1", [surveyId])).rowCount) throw new UserError("This survey already has answers, so its questions can't change. Make a new survey instead.");
    for (const q of qs) if ((q.kind === "choice" || q.kind === "multi") && (q.options?.length ?? 0) < 2) throw new UserError(`"${q.text}" needs at least two options.`);
    await tx.query("DELETE FROM svy_question WHERE survey_id = $1", [surveyId]);
    for (const [i, q] of qs.entries()) {
      await tx.query("INSERT INTO svy_question (tenant_id, survey_id, seq, text, kind, options, required) VALUES ($1,$2,$3,$4,$5,$6,$7)", [ctx.tenantId, surveyId, i + 1, q.text, q.kind, q.kind === "choice" || q.kind === "multi" ? q.options : [], q.required ?? false]);
    }
  });
  return listQuestions(ctx, surveyId);
}

// ---------------------------------------------------------------- answering (no sign-in)

function split(token: string): [string, string] | null {
  const [t, s] = token.split(".");
  return t && s && UUID.test(t) ? [t, s] : null;
}

export interface PublicSurvey { id: string; title: string; description: string | null; company: string; questions: Question[] }

/** What a visitor sees: an open survey and its questions. The same "nothing" for a wrong link or a closed survey. */
export async function viewPublicSurvey(token: string): Promise<PublicSurvey | null> {
  const p = split(token);
  if (!p) return null;
  return withTenant(p[0], async (tx) => {
    const s = (await tx.query("SELECT id, title, description, (SELECT name FROM tenant) AS company FROM svy_survey WHERE public_token = $1 AND is_open", [p[1]])).rows[0];
    if (!s) return null;
    const questions = (await tx.query("SELECT id, seq, text, kind, options, required FROM svy_question WHERE survey_id = $1 ORDER BY seq", [s.id])).rows as Question[];
    return { ...s, questions } as PublicSurvey;
  });
}

/** Record one visitor's answers. Every answer is checked against its question; nothing is stored unless the whole form is acceptable. */
export async function submitResponse(token: string, answers: Record<string, string | string[]>, respondent?: string): Promise<void> {
  const p = split(token);
  if (!p) throw new UserError("This survey isn't open any more.");
  await withTenant(p[0], async (tx) => {
    const s = (await tx.query("SELECT id FROM svy_survey WHERE public_token = $1 AND is_open FOR SHARE", [p[1]])).rows[0];
    if (!s) throw new UserError("This survey isn't open any more.");
    const qs = (await tx.query("SELECT id, seq, text, kind, options, required FROM svy_question WHERE survey_id = $1 ORDER BY seq", [s.id])).rows as Question[];
    const rows: [string, string][] = [];
    for (const q of qs) {
      const raw = answers[q.id];
      const list = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).map((x) => String(x).trim()).filter(Boolean);
      if (!list.length) {
        if (q.required) throw new UserError(`Please answer: ${q.text}`);
        continue;
      }
      if (q.kind === "text") {
        if (list[0]!.length > 2000) throw new UserError(`The answer to "${q.text}" is too long.`);
        rows.push([q.id, list[0]!]);
      } else if (q.kind === "rating") {
        if (!/^[1-5]$/.test(list[0]!)) throw new UserError(`Choose a rating from 1 to 5 for: ${q.text}`);
        rows.push([q.id, list[0]!]);
      } else if (q.kind === "choice") {
        if (list.length !== 1 || !q.options.includes(list[0]!)) throw new UserError(`Choose one of the options for: ${q.text}`);
        rows.push([q.id, list[0]!]);
      } else {
        if (list.some((x) => !q.options.includes(x))) throw new UserError(`Choose from the options for: ${q.text}`);
        rows.push([q.id, [...new Set(list)].join("\n")]);
      }
    }
    if (!rows.length) throw new UserError("Please answer at least one question.");
    const r = await tx.query("INSERT INTO svy_response (tenant_id, survey_id, respondent) VALUES ($1,$2,$3) RETURNING id", [p[0], s.id, (respondent ?? "").trim().slice(0, 120) || null]);
    for (const [qid, value] of rows) await tx.query("INSERT INTO svy_answer (tenant_id, response_id, question_id, value) VALUES ($1,$2,$3,$4)", [p[0], r.rows[0].id, qid, value]);
  });
}

// ---------------------------------------------------------------- results

export interface QuestionResult {
  question: Question;
  answered: number;
  /** Choice and multiple choice: how many picked each option. Rating: how many gave each of 1 to 5. */
  counts: { label: string; count: number }[];
  average: string | null;
  texts: { value: string; respondent: string | null; at: string }[];
}

export async function surveyResults(ctx: Ctx, surveyId: string): Promise<{ responses: number; results: QuestionResult[] }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow(tx, ctx, catalogue, SURVEY, surveyId);
    const qs = (await tx.query("SELECT id, seq, text, kind, options, required FROM svy_question WHERE survey_id = $1 ORDER BY seq", [surveyId])).rows as Question[];
    const responses = (await tx.query("SELECT count(*)::int AS n FROM svy_response WHERE survey_id = $1", [surveyId])).rows[0].n as number;
    const results: QuestionResult[] = [];
    for (const q of qs) {
      const answered = (await tx.query("SELECT count(*)::int AS n FROM svy_answer WHERE question_id = $1", [q.id])).rows[0].n as number;
      let counts: { label: string; count: number }[] = [];
      let average: string | null = null;
      let texts: QuestionResult["texts"] = [];
      if (q.kind === "choice" || q.kind === "multi") {
        const r = await tx.query(
          `SELECT o AS label, count(a.question_id)::int AS count FROM unnest($1::text[]) WITH ORDINALITY AS u(o, n)
             LEFT JOIN svy_answer a ON a.question_id = $2 AND o = ANY(string_to_array(a.value, E'\\n')) GROUP BY o, n ORDER BY n`,
          [q.options, q.id],
        );
        counts = r.rows;
      } else if (q.kind === "rating") {
        const r = await tx.query("SELECT g::text AS label, count(a.question_id)::int AS count FROM generate_series(1, 5) g LEFT JOIN svy_answer a ON a.question_id = $1 AND a.value = g::text GROUP BY g ORDER BY g", [q.id]);
        counts = r.rows;
        average = (await tx.query("SELECT round(avg(value::numeric), 2)::text AS a FROM svy_answer WHERE question_id = $1", [q.id])).rows[0].a;
      } else {
        texts = (await tx.query("SELECT a.value, r.respondent, r.submitted_at::text AS at FROM svy_answer a JOIN svy_response r ON r.id = a.response_id WHERE a.question_id = $1 ORDER BY r.submitted_at DESC LIMIT 50", [q.id])).rows;
      }
      results.push({ question: q, answered, counts, average, texts });
    }
    return { responses, results };
  });
}
