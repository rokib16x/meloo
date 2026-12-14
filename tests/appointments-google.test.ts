import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bookSlot, cancelBooking, cancelWithToken, confirmBooking, listBookings, publicSlots, saveType } from "../modules/appointments/service";
import { authUrl, connectWithCode, disconnectGoogle, googleStatus, makeState, readState, type Fetcher } from "../modules/appointments/google";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, typeId: string, monday: string;
const BASE = "https://shop.example";
const REDIRECT = `${BASE}/api/google/callback`;
const idToken = `x.${Buffer.from(JSON.stringify({ email: "boss@gmail.test" })).toString("base64url")}.y`;

function nextMonday(): string {
  const d = new Date(Date.now() + 8 * 86400_000);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** A pretend Google: records every call; `busy` is what freeBusy answers with. */
function fakeGoogle(busy: [string, string][] = [], eventOk = true) {
  const calls: { url: string; method: string; body: string }[] = [];
  const f: Fetcher = async (url, init) => {
    calls.push({ url, method: init?.method ?? "GET", body: init?.body ?? "" });
    const reply = (ok: boolean, j: unknown) => ({ ok, status: ok ? 200 : 400, json: async () => j });
    if (url.includes("oauth2.googleapis.com/token")) return reply(true, (init?.body ?? "").includes("authorization_code") ? { refresh_token: "r-token", id_token: idToken } : { access_token: "a-token", expires_in: 3600 });
    if (url.includes("/freeBusy")) return reply(true, { calendars: { primary: { busy: busy.map(([start, end]) => ({ start, end })) } } });
    if (url.includes("/events") && init?.method === "POST") return eventOk ? reply(true, { id: "g-evt-1", hangoutLink: "https://meet.google.com/abc-defg-hij" }) : reply(false, { error: { message: "Calendar usage limits exceeded." } });
    return reply(true, {});
  };
  return { f, calls };
}

beforeAll(async () => {
  process.env.GOOGLE_CLIENT_ID = "cid";
  process.env.GOOGLE_CLIENT_SECRET = "csecret";
  await freshDb();
  t = await newTenant("apptg");
  await installModules(t, catalogue, ["appointments"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Appointments Manager", "Calendar Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  monday = nextMonday();
  typeId = (await saveType(boss, { name: "Intro call", slug: "intro", staffId: boss.userId, durationMinutes: 30, minNoticeHours: 4, maxDaysAhead: 60, addMeet: true, hours: [{ weekday: 1, start: "09:00", end: "11:00" }] })).id;
});
afterAll(closePools);

describe("Google Calendar", () => {
  it("signs the connection state and rejects tampering or old links", () => {
    const s = makeState(boss);
    expect(readState(s)).toEqual({ tenantId: t, userId: boss.userId });
    expect(readState(s.slice(0, -2) + "xx")).toBeNull();
    expect(readState(s, Date.now() + 20 * 60_000)).toBeNull();
    expect(authUrl(boss, REDIRECT)).toContain("access_type=offline");
  });

  it("without a connection, slots follow the Meloo calendar only and nothing is sent to Google", async () => {
    const { f, calls } = fakeGoogle();
    expect((await publicSlots(t, typeId, monday, f)).length).toBe(4);
    expect(calls).toHaveLength(0);
  });

  it("connects with a code, stores only an encrypted token and can disconnect", async () => {
    const { f } = fakeGoogle();
    await expect(connectWithCode("bad.state", "c", REDIRECT, f)).rejects.toThrow(/expired/);
    await connectWithCode(makeState(boss), "the-code", REDIRECT, f);
    expect(await googleStatus(boss)).toMatchObject({ connected: true, email: "boss@gmail.test" });
    const row = await withTenant(t, async (tx) => (await tx.query("SELECT refresh_token_enc FROM appt_google")).rows[0]);
    expect(row.refresh_token_enc).not.toContain("r-token");
    await disconnectGoogle(boss);
    expect((await googleStatus(boss)).connected).toBe(false);
    await connectWithCode(makeState(boss), "the-code", REDIRECT, f);
  });

  it("hides times that are busy in Google, so outsiders cannot double-book", async () => {
    const start = Date.parse(`${monday}T09:00:00+06:00`);
    const busy: [string, string][] = [[new Date(start + 30 * 60_000).toISOString(), new Date(start + 60 * 60_000).toISOString()]];
    const { f } = fakeGoogle(busy);
    const slots = await publicSlots(t, typeId, monday, f);
    expect(slots.map((s) => new Date(s.starts_at).toISOString())).not.toContain(busy[0]![0]);
    expect(slots).toHaveLength(3);
    // a busy slot cannot be booked by hand either
    await expect(bookSlot(t, typeId, { name: "Late", email: "late@guest.test", startsAt: busy[0]![0] }, BASE, f)).rejects.toThrow(/taken|no longer open/);
  });

  it("puts a booking on Google with a Meet link and removes it when the guest cancels", async () => {
    const { f, calls } = fakeGoogle();
    const startsAt = new Date(Date.parse(`${monday}T09:00:00+06:00`)).toISOString();
    const r = await bookSlot(t, typeId, { name: "Gia", email: "gia@guest.test", startsAt }, BASE, f);
    const post = calls.find((c) => c.method === "POST" && c.url.includes("/events"))!;
    expect(post.url).toContain("conferenceDataVersion=1");
    expect(JSON.parse(post.body).attendees[0].email).toBe("gia@guest.test");
    const b = (await listBookings(boss)).find((x) => x.name === "Gia")!;
    expect(b).toMatchObject({ google_event_id: "g-evt-1", meet_url: "https://meet.google.com/abc-defg-hij" });
    await cancelWithToken(r.token, f);
    expect(calls.some((c) => c.method === "DELETE" && c.url.includes("/events/g-evt-1"))).toBe(true);
  });

  it("still books when Google refuses, and records why", async () => {
    const { f } = fakeGoogle([], false);
    const startsAt = new Date(Date.parse(`${monday}T10:00:00+06:00`)).toISOString();
    await bookSlot(t, typeId, { name: "Hal", email: "hal@guest.test", startsAt }, BASE, f);
    const b = (await listBookings(boss)).find((x) => x.name === "Hal")!;
    expect(b.status).toBe("confirmed");
    expect(b.google_event_id).toBeNull();
    expect((await googleStatus(boss)).error).toMatch(/limits/);
  });
  it("invites the guest on Google only once a booking waiting for confirmation is confirmed", async () => {
    const byHand = (await saveType(boss, { name: "Site visit", slug: "visit", staffId: boss.userId, durationMinutes: 30, minNoticeHours: 4, maxDaysAhead: 60, addMeet: true, autoConfirm: false, hours: [{ weekday: 1, start: "09:00", end: "11:00" }] })).id;
    const { f, calls } = fakeGoogle();
    const at = (hm: string) => new Date(Date.parse(`${monday}T${hm}:00+06:00`)).toISOString();
    expect((await bookSlot(t, byHand, { name: "Ivy", email: "ivy@guest.test", startsAt: at("09:30") }, BASE, f)).status).toBe("pending");
    expect(calls.some((c) => c.method === "POST" && c.url.includes("/events"))).toBe(false);
    const ivy = (await listBookings(boss)).find((x) => x.name === "Ivy")!;
    await confirmBooking(boss, ivy.id, f);
    expect(calls.filter((c) => c.method === "POST" && c.url.includes("/events"))).toHaveLength(1);
    expect((await listBookings(boss)).find((x) => x.name === "Ivy")).toMatchObject({ status: "confirmed", google_event_id: "g-evt-1" });
    // Declining one that was never confirmed has nothing to remove from Google.
    await bookSlot(t, byHand, { name: "Jay", email: "jay@guest.test", startsAt: at("10:30") }, BASE, f);
    const jay = (await listBookings(boss)).find((x) => x.name === "Jay")!;
    await cancelBooking(boss, jay.id, f);
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  });
});
