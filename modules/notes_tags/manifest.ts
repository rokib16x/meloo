import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "notes_tags",
  version: "0.1.0",
  label: "Note Tags",
  category: "Productivity",
  depends: ["notes"],
  entities: { "notes_tags.note_tag": { table: "note_tag" } },
  ownedTables: ["note_tag"],
  acl: [
    { group: "notes.user", entity: "notes_tags.note_tag", read: true, write: true, create: true, delete: true },
    { group: "notes.manager", entity: "notes_tags.note_tag", read: true, write: true, create: true, delete: true },
  ],
  rules: [
    { name: "Members see their own tags", entity: "notes_tags.note_tag", group: "notes.user", predicate: { all: [{ field: "owner_id", op: "eq", value: "$user.id" }] } },
    { name: "Managers see all tags", entity: "notes_tags.note_tag", group: "notes.manager", predicate: { all: [] } },
  ],
});
