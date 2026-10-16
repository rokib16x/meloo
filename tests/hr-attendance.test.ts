import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addAttendance, attendanceSummary, checkIn, checkOut, deleteAttendance, listAttendance, setWorkHours, updateAttendance, whoIsIn } from "../modules/hr/attendance";
import { createEmployee } from "../modules/hr/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let hr: Ctx, ann: Ctx, bob: Ctx, stranger: Ctx, annEmp: string, bobEmp: string;
const at = (day: string, h: number, m = 0) => `${day}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("att");
  await installModules(t, catalogue, ["hr"]);
  hr = await newUser(t, "hana", "Owner");
  const roles = await listRoles(hr);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(hr, hr.userId, ["Owner", "HR Officer"].map(id));
  ann = await newUser(t, "ann");
  bob = await newUser(t, "bob");
  stranger = await newUser(t, "stranger");
  await setUserRoles(hr, ann.userId, [id("Employee")]);
  await setUserRoles(hr, bob.userId, [id("Employee")]);
  await setUserRoles(hr, stranger.userId, [id("Employee")]);
  annEmp = (await createEmployee(hr, { name: "Ann Rahman", userId: ann.userId })).id;
  bobEmp = (await createEmployee(hr, { name: "Bob Karim", userId: bob.userId })).id;
});
afterAll(closePools);

describe("checking in and out", () => {
  it("opens a stretch, refuses a second one, and closes it", async () => {
    const a = await checkIn(ann);
    expect(a).toMatchObject({ check_out: null, source: "self" });
    await expect(checkIn(ann)).rejects.toThrow(/already checked in/);
    expect((await whoIsIn(hr)).map((x) => x.employee_name)).toEqual(["Ann Rahman"]);
    const done = await checkOut(ann);
    expect(done.check_out).not.toBeNull();
    await expect(checkOut(ann)).rejects.toThrow(/not checked in/);
    expect(await whoIsIn(hr)).toEqual([]);
  });

  it("needs an employee record", async () => {
    await expect(checkIn(stranger)).rejects.toBeInstanceOf(UserError);
  });

  it("shows people only their own attendance, and HR everyone's", async () => {
    await checkIn(bob);
    await checkOut(bob);
    expect((await listAttendance(ann)).rows.every((r) => r.employee_id === annEmp)).toBe(true);
    expect((await listAttendance(hr)).rows.map((r) => r.employee_id).sort()).toEqual([annEmp, bobEmp].sort());
  });
});

describe("HR corrections", () => {
  it("add a missing record, refuse overlaps, and adjust or delete", async () => {
    const a = await addAttendance(hr, { employeeId: annEmp, checkIn: at("2026-01-05", 9), checkOut: at("2026-01-05", 17, 30), note: "Forgot to check out" });
    expect(a.source).toBe("manual");
    await expect(addAttendance(hr, { employeeId: annEmp, checkIn: at("2026-01-05", 16), checkOut: at("2026-01-05", 18) })).rejects.toThrow(/overlaps/);
    await expect(addAttendance(hr, { employeeId: annEmp, checkIn: at("2026-01-06", 10), checkOut: at("2026-01-06", 9) })).rejects.toThrow(/after/);
    const fixed = await updateAttendance(hr, a.id, { checkOut: at("2026-01-05", 18) });
    expect(new Date(fixed.check_out as string).toISOString()).toBe("2026-01-05T18:00:00.000Z");
    await deleteAttendance(hr, a.id);
    expect((await listAttendance(hr, { employeeId: annEmp, from: "2026-01-05", to: "2026-01-05" })).total).toBe(0);
  });

  it("are not open to ordinary employees", async () => {
    await expect(addAttendance(ann, { employeeId: annEmp, checkIn: at("2026-01-07", 9), checkOut: at("2026-01-07", 17) })).rejects.toBeInstanceOf(ForbiddenError);
    const mine = (await listAttendance(ann)).rows[0]!;
    await expect(updateAttendance(ann, mine.id, { checkOut: at("2026-01-07", 23) })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deleteAttendance(ann, mine.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setWorkHours(ann, 6)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("summary", () => {
  it("adds hours per day, counts overtime over the working day, and honours the setting", async () => {
    await addAttendance(hr, { employeeId: bobEmp, checkIn: at("2026-02-01", 8), checkOut: at("2026-02-01", 12) });
    await addAttendance(hr, { employeeId: bobEmp, checkIn: at("2026-02-01", 13), checkOut: at("2026-02-01", 19, 30) });
    await addAttendance(hr, { employeeId: bobEmp, checkIn: at("2026-02-02", 9), checkOut: at("2026-02-02", 16) });
    let s = (await attendanceSummary(hr, { from: "2026-02-01", to: "2026-02-28" })).find((x) => x.employee_name === "Bob Karim")!;
    expect(s).toMatchObject({ days: 2, hours: "17.50", overtime: "2.50" });
    await setWorkHours(hr, 7);
    s = (await attendanceSummary(hr, { from: "2026-02-01", to: "2026-02-28" })).find((x) => x.employee_name === "Bob Karim")!;
    expect(s.overtime).toBe("3.50");
    expect((await attendanceSummary(ann, { from: "2026-02-01", to: "2026-02-28" })).find((x) => x.employee_name === "Bob Karim")).toBeUndefined();
    await expect(setWorkHours(hr, 0)).rejects.toBeInstanceOf(UserError);
  });
});

describe("attendance over the API", () => {
  it("lists records and lets HR add one", async () => {
    const { handle } = await import("../src/platform/api/http");
    const { createApiToken } = await import("../src/platform/api/tokens");
    const W = await createApiToken(hr, "w", "write");
    const call = async (method: string, path: string, body?: unknown) => {
      const [p] = path.split("?");
      const res = await handle(new Request(`http://x/api/v1/${path}`, { method, headers: { authorization: `Bearer ${W}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), p!.split("/"));
      return { status: res.status, json: await res.json() };
    };
    const made = await call("POST", "attendances", { employeeId: annEmp, checkIn: at("2026-03-01", 9), checkOut: at("2026-03-01", 12) });
    expect(made.status).toBe(201);
    const got = await call("GET", `attendances/${made.json.data.id}`);
    expect(got.json.data).toMatchObject({ employeeName: "Ann Rahman", hours: "3.00", source: "manual" });
  });
});
