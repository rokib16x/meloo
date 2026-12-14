import { describe, expect, it } from "vitest";
import { dateRange, parseSearch, periodRange, searchHref, termValues, type SearchSpec } from "../src/app/ui/kit/search";

const spec: SearchSpec = {
  filters: [{ key: "status:draft", label: "Draft", group: "status" }],
  groupBy: [{ key: "customer", label: "Customer" }],
  fields: [{ key: "number", label: "Number" }, { key: "customer", label: "Customer" }],
  dates: [{ key: "order_date", label: "Order date" }],
  views: ["list", "kanban"],
};

describe("the search address", () => {
  it("reads text per field, OR-ed within a field, and ignores fields the screen does not offer", () => {
    const st = parseSearch(spec, { s: ["customer:burger", "customer:nadia", "customer:burger", "secret:x", "number:SO-1"], d: "order_date:last_month,nope:this_year" });
    expect(termValues(st, "customer")).toEqual(["burger", "nadia"]);
    expect(termValues(st, "number")).toEqual(["SO-1"]);
    expect(st.terms.secret).toBeUndefined();
    expect(st.dates).toEqual({ order_date: "last_month" });
  });

  it("writes it back, after a base that has its own query", () => {
    const st = parseSearch(spec, { s: "customer:a b", d: "order_date:this_year" });
    expect(searchHref("/billing?type=customer", st)).toBe("/billing?type=customer&s=customer%3Aa+b&d=order_date%3Athis_year");
    expect(searchHref("/sales", st, { terms: {}, dates: {} })).toBe("/sales");
  });

  it("turns a period into dates, from inclusive and to exclusive", () => {
    const now = new Date(2026, 0, 20);
    expect(periodRange("this_month", now)).toEqual({ from: "2026-01-01", to: "2026-02-01" });
    expect(periodRange("last_month", now)).toEqual({ from: "2025-12-01", to: "2026-01-01" });
    expect(periodRange("last_quarter", now)).toEqual({ from: "2025-10-01", to: "2026-01-01" });
    expect(periodRange("last_year", now)).toEqual({ from: "2025-01-01", to: "2026-01-01" });
    expect(dateRange(parseSearch(spec, {}), "order_date")).toBeUndefined();
  });

  describe("default filters", () => {
    const spec2: SearchSpec = { filters: [{ key: "state:active", label: "Working here", group: "state" }, { key: "state:left", label: "Left", group: "state" }], groupBy: [], views: ["list"], defaults: ["state:active"] };
    it("applies the defaults when the screen is opened plainly", () => {
      expect(parseSearch(spec2, {}).filters).toEqual(["state:active"]);
    });
    it("keeps the address clean while the defaults are on, and remembers when they are removed", () => {
      const st = parseSearch(spec2, {});
      expect(searchHref("/hr", st)).toBe("/hr");
      const cleared = searchHref("/hr", st, { filters: [] });
      expect(cleared).toBe("/hr?f=");
      expect(parseSearch(spec2, { f: "" }).filters).toEqual([]);
      expect(searchHref("/hr", st, { filters: ["state:left"] })).toBe("/hr?f=state%3Aleft");
    });
  });
});
