import { listColleagues } from "@modules/calendar/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { createEventAction } from "../actions";
import { EventForm } from "../event-form";

export const dynamic = "force-dynamic";

export default async function NewMeeting({ searchParams }: { searchParams: Promise<{ date?: string; entity?: string; record?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const colleagues = await orNotFound(listColleagues(s));
  return (
    <main style={{ maxWidth: 640 }}>
      <ControlPanel crumbs={[{ label: t("Calendar"), href: "/calendar" }, { label: t("New meeting") }]} />
      <div className="card"><EventForm action={createEventAction} colleagues={colleagues} me={s.userId} submit={t("Create meeting")} defaults={{ date: /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? "") ? sp.date : undefined, entity: sp.entity, recordId: sp.record }} /></div>
    </main>
  );
}
