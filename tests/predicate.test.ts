import { describe, expect, it } from "vitest";
import { compilePredicate } from "../src/platform/security/predicate";

const refs = { "$user.id": "u-1", "$tenant.id": "t-1" };

describe("compilePredicate", () => {
  it("empty predicate means every row", () => {
    expect(compilePredicate({ all: [] }, refs, 1)).toEqual({ sql: "TRUE", params: [] });
  });

  it("binds values and resolves references", () => {
    const c = compilePredicate({ all: [{ field: "owner_id", op: "eq", value: "$user.id" }, { field: "state", op: "neq", value: "done" }] }, refs, 3);
    expect(c.sql).toBe('("owner_id" = $3 AND "state" IS DISTINCT FROM $4)');
    expect(c.params).toEqual(["u-1", "done"]);
  });

  it("supports in and is_null", () => {
    const c = compilePredicate({ all: [{ field: "outlet_id", op: "in", value: ["a", "$tenant.id"] }, { field: "archived_at", op: "is_null" }] }, refs, 1);
    expect(c.sql).toBe('("outlet_id" = ANY($1) AND "archived_at" IS NULL)');
    expect(c.params).toEqual([["a", "t-1"]]);
  });

  it("rejects hostile column names and unknown references", () => {
    expect(() => compilePredicate({ all: [{ field: "x; DROP TABLE note", op: "eq", value: 1 }] }, refs, 1)).toThrow(/Invalid column/);
    expect(() => compilePredicate({ all: [{ field: "a", op: "eq", value: "$user.password" }] }, refs, 1)).toThrow(/Unknown reference/);
  });
});
