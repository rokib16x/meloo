import { describe, expect, it } from "vitest";

// The glue modules register things when the module graph loads. Which file the app happens to import first differs from page to page,
// so every entry point a page or the API uses must load cleanly on its own, in a fresh process.
describe("loading the module graph", () => {
  it("works whichever file is imported first", async () => {
    const credit = await import("../modules/sales/credit");
    const index = await import("../modules/index");
    expect(typeof credit.creditStatus).toBe("function");
    expect(index.catalogue.entityTable("sales.order")).toBe("sales_order");
    const { exposureProviders } = await import("../modules/sales/exposure");
    expect(exposureProviders().map((p) => p.module)).toContain("sales_billing");
  });
});
