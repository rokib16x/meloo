import { describe, expect, it } from "vitest";
import { emit, onEvent } from "../src/platform/events";

describe("event handlers", () => {
  it("run once per module even when the same code registers itself twice (separate bundles, hot reload)", async () => {
    const calls: string[] = [];
    // Two copies of "the same" handler whose source text differs, as it does between bundles.
    onEvent("test.event", "ghost_module", async () => { calls.push("first copy"); });
    onEvent("test.event", "ghost_module", async () => { calls.push("second copy"); });
    // A module that is not installed is skipped altogether, so use the registry directly through emit with a fake transaction.
    const tx = { query: async (sql: string) => (sql.includes("module_state") ? { rows: [{ module: "ghost_module" }] } : { rows: [], rowCount: 0 }) };
    await emit(tx as never, { tenantId: "00000000-0000-0000-0000-000000000000", userId: "00000000-0000-0000-0000-000000000000" }, "test.event", {}).catch(() => undefined);
    expect(calls).toEqual(["second copy"]);
  });

  it("lets a module keep two handlers for one event by giving them keys", async () => {
    const calls: string[] = [];
    onEvent("test.keyed", "ghost_module", async () => { calls.push("a"); }, "a");
    onEvent("test.keyed", "ghost_module", async () => { calls.push("b"); }, "b");
    onEvent("test.keyed", "ghost_module", async () => { calls.push("a again"); }, "a");
    const tx = { query: async (sql: string) => (sql.includes("module_state") ? { rows: [{ module: "ghost_module" }] } : { rows: [], rowCount: 0 }) };
    await emit(tx as never, { tenantId: "00000000-0000-0000-0000-000000000000", userId: "00000000-0000-0000-0000-000000000000" }, "test.keyed", {}).catch(() => undefined);
    expect(calls).toEqual(["a again", "b"]);
  });
});
