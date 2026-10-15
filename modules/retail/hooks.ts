import { onEvent } from "@/platform/events";
import type { SalesPricePayload } from "../sales/service";
import { retailPriceTx } from "./service";

// Sales quotes and orders use the same price lists and promotions as the till, for lines nobody priced by hand.
onEvent<SalesPricePayload>("sales.price", "retail", async (tx, _ctx, p) => {
  for (const l of p.lines) {
    if (l.fixed) continue;
    l.price = await retailPriceTx(tx, l.productId, l.qty, p.customerId, l.price);
  }
});
