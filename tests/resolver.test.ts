import { describe, expect, it } from "vitest";
import { buildCatalogue } from "../src/platform/modules/catalogue";
import { defineModule } from "../src/platform/modules/define";
import { resolveInstall, resolveUninstall } from "../src/platform/modules/resolver";
import { catalogue } from "../modules";

const none = new Set<string>();
const set = (...n: string[]) => new Set(n);

describe("resolveInstall", () => {
  it("pulls in dependencies and glue modules, in dependency order", () => {
    const plan = resolveInstall(catalogue, set("base"), none, ["notes_tags"]);
    expect(plan.steps.map((s) => [s.name, s.reason])).toEqual([
      ["notes", "dependency"],
      ["notes_tags", "requested"],
      ["notes_digest", "glue"],
    ]);
  });

  it("does not install glue until every trigger is present", () => {
    const plan = resolveInstall(catalogue, set("base"), none, ["notes"]);
    expect(plan.steps.map((s) => s.name)).toEqual(["notes"]);
  });

  it("is empty when everything is already installed", () => {
    const all = set("base", "notes", "notes_tags", "notes_digest");
    expect(resolveInstall(catalogue, all, none, ["notes_tags"]).steps).toEqual([]);
  });

  it("re-enables disabled modules instead of installing them again", () => {
    const plan = resolveInstall(catalogue, set("base"), set("notes"), ["notes"]);
    expect(plan.steps).toEqual([{ name: "notes", action: "enable", reason: "requested" }]);
  });

  it("reports unknown modules", () => {
    expect(resolveInstall(catalogue, set("base"), none, ["nope"]).conflicts).toEqual(['Unknown module "nope"']);
  });

  it("detects exclusions in both directions", () => {
    const mk = (name: string, extra: object = {}) => defineModule({ name, version: "1.0.0", label: name, category: "t", ...extra });
    const cat = buildCatalogue([mk("a", { excludes: ["b"] }), mk("b")]);
    expect(resolveInstall(cat, set("a"), none, ["b"]).conflicts).toHaveLength(1);
    expect(resolveInstall(cat, set("b"), none, ["a"]).conflicts).toHaveLength(1);
  });
});

describe("resolveUninstall", () => {
  const all = set("base", "notes", "notes_tags", "notes_digest");

  it("removes dependents first", () => {
    expect(resolveUninstall(catalogue, all, "notes").remove).toEqual(["notes_digest", "notes_tags", "notes"]);
  });

  it("leaves unrelated modules alone", () => {
    expect(resolveUninstall(catalogue, all, "notes_tags").remove).toEqual(["notes_digest", "notes_tags"]);
  });

  it("blocks core modules", () => {
    expect(resolveUninstall(catalogue, all, "base").blockers.length).toBeGreaterThan(0);
  });

  it("blocks modules that are not installed", () => {
    expect(resolveUninstall(catalogue, set("base"), "notes").blockers).toEqual(['"notes" is not installed']);
  });
});

describe("catalogue validation", () => {
  const mk = (name: string, extra: object = {}) => defineModule({ name, version: "1.0.0", label: name, category: "t", ...extra });

  it("rejects dependency cycles", () => {
    expect(() => buildCatalogue([mk("a", { depends: ["b"] }), mk("b", { depends: ["a"] })])).toThrow(/cycle/i);
  });

  it("rejects unknown dependencies", () => {
    expect(() => buildCatalogue([mk("a", { depends: ["ghost"] })])).toThrow(/unknown module/);
  });

  it("rejects groups a module cannot see", () => {
    const owner = mk("owner", { groups: [{ key: "owner.user", label: "x" }] });
    const thief = mk("thief", { groups: [{ key: "thief.user", label: "y", implies: ["owner.user"] }] });
    expect(() => buildCatalogue([owner, thief])).toThrow(/cannot see/);
  });

  it("rejects names outside the module's namespace", () => {
    expect(() => mk("a", { groups: [{ key: "b.user", label: "x" }] })).toThrow(/namespace/);
  });

  it("rejects invalid manifests", () => {
    expect(() => mk("Bad Name")).toThrow(/Invalid manifest/);
  });
});
