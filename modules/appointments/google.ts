import { createHmac, timingSafeEqual } from "node:crypto";
import { decryptSecret, encryptSecret } from "@/platform/auth/secrets";
import { withTenant } from "@/platform/db/tx";
import { UserError } from "@/platform/errors";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

export type Fetcher = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
const realFetch: Fetcher = (url, init) => fetch(url, { ...(init as RequestInit), signal: AbortSignal.timeout(6000) });

const SCOPE = "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.freebusy openid email";

export const googleConfigured = (): boolean => !!process.env.GOOGLE_CLIENT_ID && !!process.env.GOOGLE_CLIENT_SECRET;
const need = () => {
  if (!googleConfigured()) throw new UserError("Google Calendar isn't set up on this server (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET).");
  return { id: process.env.GOOGLE_CLIENT_ID!, secret: process.env.GOOGLE_CLIENT_SECRET! };
};

// The state travels through Google and back: signed, so only a connection this server started is accepted.
const key = () => process.env.MELOO_SECRET_KEY ?? "meloo-development-key-not-for-production";
const mac = (s: string) => createHmac("sha256", key()).update(s).digest("base64url");
export function makeState(ctx: Ctx, now = Date.now()): string {
  const body = `${ctx.tenantId}.${ctx.userId}.${now}`;
  return `${body}.${mac(body)}`;
}
export function readState(state: string, now = Date.now()): { tenantId: string; userId: string } | null {
  const i = state.lastIndexOf(".");
  if (i < 0) return null;
  const body = state.slice(0, i);
  const a = Buffer.from(state.slice(i + 1)), b = Buffer.from(mac(body));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const [tenantId, userId, at] = body.split(".");
  if (!tenantId || !userId || now - Number(at) > 15 * 60_000) return null;
  return { tenantId, userId };
}

export function authUrl(ctx: Ctx, redirectUri: string): string {
  const c = need();
  const p = new URLSearchParams({ client_id: c.id, redirect_uri: redirectUri, response_type: "code", scope: SCOPE, access_type: "offline", prompt: "consent", state: makeState(ctx) });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

/** The person came back from Google with a code: trade it for a refresh token and keep it, encrypted. */
export async function connectWithCode(state: string, code: string, redirectUri: string, fetcher: Fetcher = realFetch): Promise<void> {
  const who = readState(state);
  if (!who) throw new UserError("This connection link has expired. Start again.");
  const c = need();
  const res = await fetcher("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code, client_id: c.id, client_secret: c.secret, redirect_uri: redirectUri, grant_type: "authorization_code" }).toString() });
  const j = (await res.json()) as { refresh_token?: string; id_token?: string };
  if (!res.ok || !j.refresh_token) throw new UserError("Google did not give access. Try again and allow calendar access.");
  let email: string | null = null;
  try { email = (JSON.parse(Buffer.from((j.id_token ?? "").split(".")[1] ?? "", "base64url").toString()) as { email?: string }).email ?? null; } catch { /* the email is only shown to the person */ }
  await withTenant(who.tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO appt_google (tenant_id, user_id, email, refresh_token_enc) VALUES ($1,$2,$3,$4)
       ON CONFLICT (tenant_id, user_id) DO UPDATE SET email = $3, refresh_token_enc = $4, connected_at = now(), last_error = NULL`,
      [who.tenantId, who.userId, email, encryptSecret(Buffer.from(j.refresh_token!, "utf8"))],
    );
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity) VALUES ($1,$2,'appointments.google.connect','appointments.type')", [who.tenantId, who.userId]);
  });
}

export async function googleStatus(ctx: Ctx): Promise<{ configured: boolean; connected: boolean; email: string | null; error: string | null }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "appointments.type", "read");
    const r = (await tx.query("SELECT email, last_error FROM appt_google WHERE user_id = $1", [ctx.userId])).rows[0];
    return { configured: googleConfigured(), connected: !!r, email: r?.email ?? null, error: r?.last_error ?? null };
  });
}

export async function disconnectGoogle(ctx: Ctx): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "appointments.type", "read");
    await tx.query("DELETE FROM appt_google WHERE user_id = $1", [ctx.userId]);
  });
}

// ---------------------------------------------------------------- talking to Google for a connected person

const tokens = new Map<string, { token: string; until: number }>();

async function accessToken(tenantId: string, userId: string, fetcher: Fetcher): Promise<{ token: string; calendar: string } | null> {
  const row = await withTenant(tenantId, async (tx) => (await tx.query("SELECT refresh_token_enc, calendar_id FROM appt_google WHERE user_id = $1", [userId])).rows[0] as { refresh_token_enc: string; calendar_id: string } | undefined);
  if (!row) return null;
  const k = `${tenantId}:${userId}`;
  const hit = tokens.get(k);
  if (hit && hit.until > Date.now() + 30_000) return { token: hit.token, calendar: row.calendar_id };
  const c = need();
  const res = await fetcher("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, refresh_token: decryptSecret(row.refresh_token_enc).toString("utf8"), grant_type: "refresh_token" }).toString() });
  const j = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!res.ok || !j.access_token) {
    await withTenant(tenantId, (tx) => tx.query("UPDATE appt_google SET last_error = 'Google no longer accepts the connection. Connect again.' WHERE user_id = $1", [userId]));
    return null;
  }
  tokens.set(k, { token: j.access_token, until: Date.now() + (j.expires_in ?? 3600) * 1000 });
  return { token: j.access_token, calendar: row.calendar_id };
}

/** Stretches of time already taken in the person's Google Calendar. Nothing (not an error) when they are not connected or Google can't be reached: slots then follow our own calendar only. */
export async function googleBusy(tenantId: string, userId: string, from: string, to: string, fetcher: Fetcher = realFetch): Promise<[string, string][]> {
  if (!googleConfigured()) return [];
  try {
    const a = await accessToken(tenantId, userId, fetcher);
    if (!a) return [];
    const res = await fetcher("https://www.googleapis.com/calendar/v3/freeBusy", { method: "POST", headers: { Authorization: `Bearer ${a.token}`, "Content-Type": "application/json" }, body: JSON.stringify({ timeMin: from, timeMax: to, items: [{ id: a.calendar }] }) });
    if (!res.ok) return [];
    const j = (await res.json()) as { calendars?: Record<string, { busy?: { start: string; end: string }[] }> };
    return (j.calendars?.[a.calendar]?.busy ?? []).map((b) => [b.start, b.end] as [string, string]);
  } catch {
    return [];
  }
}

export interface GoogleEventInput { title: string; description: string; location: string | null; startsAt: string; endsAt: string; guestEmail: string; guestName: string; meet: boolean; requestId: string }

/** Put the booking in the person's Google Calendar, inviting the guest (Google emails them) and, if asked, adding a Meet link. */
export async function googleCreateEvent(tenantId: string, userId: string, e: GoogleEventInput, fetcher: Fetcher = realFetch): Promise<{ id: string; meetUrl: string | null } | null> {
  if (!googleConfigured()) return null;
  try {
    const a = await accessToken(tenantId, userId, fetcher);
    if (!a) return null;
    const body: Record<string, unknown> = {
      summary: e.title, description: e.description, location: e.location ?? undefined, start: { dateTime: e.startsAt }, end: { dateTime: e.endsAt },
      attendees: [{ email: e.guestEmail, displayName: e.guestName }],
      ...(e.meet ? { conferenceData: { createRequest: { requestId: e.requestId, conferenceSolutionKey: { type: "hangoutsMeet" } } } } : {}),
    };
    const res = await fetcher(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(a.calendar)}/events?sendUpdates=all${e.meet ? "&conferenceDataVersion=1" : ""}`, { method: "POST", headers: { Authorization: `Bearer ${a.token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = (await res.json()) as { id?: string; hangoutLink?: string; error?: { message?: string } };
    if (!res.ok || !j.id) {
      await withTenant(tenantId, (tx) => tx.query("UPDATE appt_google SET last_error = $2 WHERE user_id = $1", [userId, (j.error?.message ?? "Google refused the event.").slice(0, 200)]));
      return null;
    }
    await withTenant(tenantId, (tx) => tx.query("UPDATE appt_google SET last_error = NULL WHERE user_id = $1", [userId]));
    return { id: j.id, meetUrl: j.hangoutLink ?? null };
  } catch {
    return null;
  }
}

export async function googleDeleteEvent(tenantId: string, userId: string, eventId: string, fetcher: Fetcher = realFetch): Promise<void> {
  if (!googleConfigured()) return;
  try {
    const a = await accessToken(tenantId, userId, fetcher);
    if (!a) return;
    await fetcher(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(a.calendar)}/events/${encodeURIComponent(eventId)}?sendUpdates=all`, { method: "DELETE", headers: { Authorization: `Bearer ${a.token}` } });
  } catch { /* the booking is cancelled here either way */ }
}
