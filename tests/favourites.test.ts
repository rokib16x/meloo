import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { UserError } from "../src/platform/errors";
import { deleteFavourite, listFavourites, saveFavourite } from "../src/platform/records/favourites";
import type { Ctx } from "../src/platform/security/authorize";
import { closePools, freshDb, newTenant, newUser } from "./helpers";

let ann: Ctx, bob: Ctx;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("fav");
  ann = await newUser(t, "ann", "Owner");
  bob = await newUser(t, "bob", "Owner");
});
afterAll(closePools);

describe("favourite searches", () => {
  it("are private by default, shared on request, and replaced when saved again under the same name", async () => {
    await saveFavourite(ann, { base: "/sales", name: "Open quotes", query: "f=status%3Adraft&view=graph" });
    await saveFavourite(ann, { base: "/sales", name: "Big ones", query: "q=big", shared: true });
    expect((await listFavourites(bob, "/sales")).map((f) => f.name)).toEqual(["Big ones"]);
    expect((await listFavourites(bob, "/sales"))[0]).toMatchObject({ mine: false, owner: expect.any(String) });
    expect((await listFavourites(ann, "/sales")).map((f) => f.name).sort()).toEqual(["Big ones", "Open quotes"]);
    await saveFavourite(ann, { base: "/sales", name: "Open quotes", query: "f=status%3Adraft" });
    expect((await listFavourites(ann, "/sales")).find((f) => f.name === "Open quotes")!.query).toBe("f=status%3Adraft");
    expect(await listFavourites(ann, "/crm")).toEqual([]);
  });

  it("can only be removed by their owner", async () => {
    const shared = (await listFavourites(bob, "/sales"))[0]!;
    await expect(deleteFavourite(bob, shared.id)).rejects.toBeInstanceOf(UserError);
    await deleteFavourite(ann, shared.id);
    expect(await listFavourites(bob, "/sales")).toEqual([]);
  });

  it("refuse odd names, addresses and queries", async () => {
    await expect(saveFavourite(ann, { base: "/sales", name: "  ", query: "" })).rejects.toBeInstanceOf(UserError);
    await expect(saveFavourite(ann, { base: "https://evil.example", name: "x", query: "" })).rejects.toBeInstanceOf(UserError);
    await expect(saveFavourite(ann, { base: "/sales", name: "x", query: "q=<script>" })).rejects.toBeInstanceOf(UserError);
    expect(await listFavourites(ann, "//evil")).toEqual([]);
  });
});
