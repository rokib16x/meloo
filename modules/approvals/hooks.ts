import { onEvent } from "@/platform/events";
import { gate, type CheckPayload } from "./service";

// Every guarded action asks "approval.check" before it goes ahead; this answers for companies that have Approvals installed.
onEvent<CheckPayload>("approval.check", "approvals", async (tx, ctx, p) => {
  await gate(tx, ctx, p);
});
