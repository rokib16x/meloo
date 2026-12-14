import { describe, expect, it } from "vitest";
import { applyToEach } from "../src/app/ui/bulk";
import { UserError } from "../src/platform/errors";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("bulk actions on ticked rows", () => {
  it("runs once per distinct id and ignores anything that is not an id", async () => {
    const seen: string[] = [];
    const r = await applyToEach([A, A, "x'; drop", 7, B], async (id) => { seen.push(id); });
    expect(seen).toEqual([A, B]);
    expect(r).toEqual({ done: 2, failed: 0, firstError: "" });
  });

  it("keeps going after a row fails and reports the first reason", async () => {
    const r = await applyToEach([A, B], async (id) => { if (id === A) throw new UserError("Add at least one line."); });
    expect(r).toEqual({ done: 1, failed: 1, firstError: "Add at least one line." });
  });

  it("does nothing for a non-list", async () => {
    expect(await applyToEach("oops", async () => {})).toEqual({ done: 0, failed: 0, firstError: "" });
  });
});
