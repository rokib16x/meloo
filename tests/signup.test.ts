import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NOT_LISTED, SIGNUP_GROUPS } from "../src/app/signup/apps";
import { login } from "../src/platform/auth/session";
import { confirmSignup, slugify, slugProblem, startSignup, type SignupInput } from "../src/platform/signup";
import { catalogue, closePools, freshDb, withAdmin, withTenant } from "./helpers";

const PW = "correct-horse-battery";
const base = (over: Partial<SignupInput> = {}): SignupInput => ({ name: "Sam Owner", company: "Sam's Shop", slug: "sams-shop", email: "sam@example.test", password: PW, apps: ["sales"], ...over });
let n = 0;
const ip = () => `test-address-${n++}`;

beforeAll(async () => {
  await freshDb();
  await withAdmin((tx) => tx.query("DELETE FROM rate_limit"));
});
afterAll(closePools);

describe("the app picker", () => {
  it("lists every app once, and only apps", () => {
    const listed = SIGNUP_GROUPS.flatMap((g) => g.apps);
    expect(new Set(listed).size).toBe(listed.length);
    const apps = [...catalogue.modules.values()].filter((m) => m.application && !NOT_LISTED.has(m.name)).map((m) => m.name);
    expect(listed.sort()).toEqual(apps.sort());
  });
});

describe("company codes", () => {
  it("are made from the company name", () => {
    expect(slugify("Sam's Shop & Co.")).toBe("sam-s-shop-co");
    expect(slugify("  --Café Dhaka--  ")).toBe("cafe-dhaka");
  });
  it("refuse short, odd and reserved codes", () => {
    expect(slugProblem("ab")).toBeTruthy();
    expect(slugProblem("Has Space")).toBeTruthy();
    expect(slugProblem("admin")).toBeTruthy();
    expect(slugProblem("sams-shop")).toBeNull();
  });
});

describe("signing up", () => {
  it("creates nothing until the code is entered, then makes the company, its owner and the chosen apps", async () => {
    const r = await startSignup(base(), ip());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect((await withAdmin((tx) => tx.query("SELECT 1 FROM tenant WHERE slug = 'sams-shop'"))).rowCount).toBe(0);
    const done = await confirmSignup(r.id, r.devCode!, ip());
    expect(done.ok).toBe(true);
    if (!done.ok) return;
    const t = done.login.user.tenantId;
    const mods = (await withTenant(t, (tx) => tx.query("SELECT module FROM module_state WHERE state = 'installed'"))).rows.map((x) => x.module);
    expect(mods).toEqual(expect.arrayContaining(["sales", "contacts", "catalog"]));
    const roles = (await withTenant(t, (tx) => tx.query("SELECT r.name FROM user_role ur JOIN role r ON r.id = ur.role_id"))).rows.map((x) => x.name);
    expect(roles).toEqual(expect.arrayContaining(["Owner", "Sales Manager"]));
    // The password they chose works for a normal sign-in.
    expect(await login("sams-shop", "sam@example.test", PW)).not.toBeNull();
    // The request is used up.
    expect((await confirmSignup(r.id, r.devCode!, ip())).ok).toBe(false);
  });

  it("applies a business type with its roles", async () => {
    const r = await startSignup(base({ company: "Pizza Place", slug: "pizza-place", email: "pia@example.test", apps: [], bundle: "cafe" }), ip());
    if (!r.ok) throw new Error(r.error);
    const done = await confirmSignup(r.id, r.devCode!, ip());
    expect(done.ok).toBe(true);
    if (done.ok) expect(done.bundle).toBe("cafe");
  });

  it("refuses a taken code, a short password, unknown apps and none at all", async () => {
    expect(await startSignup(base({ email: "other@example.test" }), ip())).toMatchObject({ ok: false });
    expect(await startSignup(base({ slug: "fresh-one", password: "short" }), ip())).toMatchObject({ ok: false });
    expect(await startSignup(base({ slug: "fresh-two", apps: ["no_such_app"] }), ip())).toMatchObject({ ok: false });
    expect(await startSignup(base({ slug: "fresh-three", apps: [] }), ip())).toMatchObject({ ok: false });
  });

  it("gives up after five wrong codes, even for the right one afterwards", async () => {
    const r = await startSignup(base({ company: "Guess Ltd", slug: "guess-ltd", email: "gus@example.test" }), ip());
    if (!r.ok) throw new Error(r.error);
    const wrong = r.devCode === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect(await confirmSignup(r.id, wrong, ip())).toMatchObject({ ok: false });
    expect(await confirmSignup(r.id, r.devCode!, ip())).toMatchObject({ ok: false, gone: true });
    expect((await withAdmin((tx) => tx.query("SELECT 1 FROM tenant WHERE slug = 'guess-ltd'"))).rowCount).toBe(0);
  });

  it("limits sign-ups per email", async () => {
    await withAdmin((tx) => tx.query("DELETE FROM rate_limit"));
    const results = [];
    for (let i = 0; i < 5; i++) results.push(await startSignup(base({ company: `Spam ${i}`, slug: `spam-${i}`, email: "spam@example.test" }), `ip-${i}`));
    expect(results.filter((r) => r.ok)).toHaveLength(3);
  });
});
