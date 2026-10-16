import type { SessionUser } from "@/platform/auth/session";
import { Attachments } from "./attachments";
import { CustomFieldsCard } from "./custom-fields";
import { ActivityCard } from "./activity";

/** What every record page offers beyond its own screen: the company's extra details, and attached files. */
export function RecordExtras({ session, entity, recordId }: { session: SessionUser; entity: string; recordId: string }) {
  return (
    <>
      <CustomFieldsCard session={session} entity={entity} recordId={recordId} />
      <Attachments session={session} entity={entity} recordId={recordId} />
      <ActivityCard session={session} recordId={recordId} />
    </>
  );
}
