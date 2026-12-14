import { listStages } from "@modules/projects/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { StageColor } from "@/app/ui/kit/stage-color";
import { deleteStageAction, saveStageAction } from "../actions";
import { AddDialog, RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function ProjectSetup() {
  const s = await requireSession();
  const t = await getT();
  const [stages, canManage] = await orNotFound(Promise.all([listStages(s), userCan(s, "projects.stage", "write")]));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Projects"), href: "/projects" }, { label: t("Setup") }]} />
      <h2>{t("Task stages")}</h2>
      <p className="muted">{t("Tasks move left to right. A stage marked as done finishes the task.")}</p>
      <ul className="plain">
        {stages.map((x) => (
          <li key={x.id}>
            {canManage ? (
              <Form action={saveStageAction} submit={t("Save")} className="inline-row"><input type="hidden" name="id" value={x.id} /><input name="name" defaultValue={x.name} required aria-label={t("Stage")} /><input name="seq" type="number" defaultValue={x.seq} style={{ width: 80 }} aria-label={t("Order")} /><label className="inline"><input type="checkbox" name="isDone" defaultChecked={x.is_done} /> {t("Finishes the task")}</label><StageColor defaultValue={x.color} /></Form>
            ) : `${x.name}${x.is_done ? ` · ${t("Finishes the task")}` : ""}`}
            {canManage && <RowMenu><Form action={deleteStageAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={x.id} /></Form></RowMenu>}
          </li>
        ))}
      </ul>
      {canManage && <AddDialog title={t("Add a stage")} trigger={t("New")} where="top"><Form action={saveStageAction} submit={t("Add a stage")}><label>{t("Stage")}<input name="name" required /></label><label className="inline"><input type="checkbox" name="isDone" /> {t("Finishes the task")}</label><label>{t("Colour")}<StageColor /></label></Form></AddDialog>}
    </main>
  );
}
