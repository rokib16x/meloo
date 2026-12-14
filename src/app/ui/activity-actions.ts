"use server";

import { catalogue } from "@modules/index";
import { requireSession } from "@/platform/auth/next";
import { myActivities } from "@/platform/records/chatter";

export interface ActivityGroup { entity: string; module: string; noun: string; label: string; late: number; today: number; future: number }

/** What the clock in the top bar shows: my open activities counted per kind of record, as late, due today and still to come. */
export async function activitySummaryAction(): Promise<ActivityGroup[]> {
  const s = await requireSession();
  const rows = await myActivities(s, catalogue, "mine");
  const today = new Date().toISOString().slice(0, 10);
  const by = new Map<string, ActivityGroup>();
  for (const r of rows) {
    const module = r.entity.split(".")[0]!;
    const g = by.get(r.entity) ?? { entity: r.entity, module, noun: r.entity.split(".")[1] ?? r.entity, label: catalogue.get(module)?.label ?? module, late: 0, today: 0, future: 0 };
    if (r.late) g.late++; else if (r.due_on === today) g.today++; else g.future++;
    by.set(r.entity, g);
  }
  return [...by.values()].sort((a, b) => b.late - a.late || b.today - a.today);
}
