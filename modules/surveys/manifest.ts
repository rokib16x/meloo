import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "surveys",
  version: "0.1.0",
  label: "Surveys",
  category: "Marketing",
  application: true,
  entities: { "surveys.survey": { table: "svy_survey", shared: true } },
  ownedTables: ["svy_answer", "svy_response", "svy_question", "svy_survey"],
  groups: [
    { key: "surveys.user", label: "Surveys: Member (make surveys, see results)" },
    { key: "surveys.manager", label: "Surveys: Manager (delete surveys and responses)", implies: ["surveys.user"] },
  ],
  acl: [
    { group: "surveys.user", entity: "surveys.survey", read: true, write: true, create: true },
    { group: "surveys.manager", entity: "surveys.survey", read: true, write: true, create: true, delete: true },
  ],
  menus: [{ key: "surveys.root", label: "Surveys", route: "/surveys", groups: ["surveys.user"], sequence: 52 }],
  roles: [
    { name: "Surveys Member", groups: ["surveys.user"] },
    { name: "Surveys Manager", groups: ["surveys.manager"] },
  ],
});
