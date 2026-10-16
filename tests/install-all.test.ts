import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getStates, installModules } from "../src/platform/modules/installer";
import { catalogue, closePools, freshDb, newTenant, withTenant } from "./helpers";

beforeAll(freshDb);
afterAll(closePools);

describe("every module together", () => {
  it("can be installed in one company without a clash of names (roles, groups, menus)", async () => {
    const t = await newTenant("everything");
    const apps = [...catalogue.modules.values()].filter((m) => m.application).map((m) => m.name);
    await installModules(t, catalogue, apps);
    const states = await withTenant(t, getStates);
    for (const name of apps) expect(states.get(name), name).toBe("installed");
  });
});
