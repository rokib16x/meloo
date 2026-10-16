import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "knowledge",
  version: "0.2.0",
  label: "Knowledge",
  category: "Productivity",
  application: true,
  depends: ["base"],
  entities: { "knowledge.article": { table: "kb_article", shared: true } },
  ownedTables: ["kb_revision", "kb_favourite", "kb_article"],
  groups: [
    { key: "knowledge.reader", label: "Knowledge: Reader (published articles)", implies: ["base.user"] },
    { key: "knowledge.author", label: "Knowledge: Author (drafts, write and publish)", implies: ["knowledge.reader"] },
    { key: "knowledge.manager", label: "Knowledge: Manager (delete)", implies: ["knowledge.author"] },
  ],
  acl: [
    { group: "knowledge.reader", entity: "knowledge.article", read: true },
    { group: "knowledge.author", entity: "knowledge.article", read: true, write: true, create: true },
    { group: "knowledge.manager", entity: "knowledge.article", read: true, write: true, create: true, delete: true, actions: ["export"] },
  ],
  rules: [
    { name: "Readers see published articles", entity: "knowledge.article", group: "knowledge.reader", predicate: { all: [{ field: "is_published", op: "eq", value: true }] } },
    // Group rules are OR-ed and an author inherits the reader's, so authors need an explicit all-rows rule to see drafts.
    { name: "Authors see all articles", entity: "knowledge.article", group: "knowledge.author", predicate: { all: [] } },
  ],
  menus: [{ key: "knowledge.root", label: "Knowledge", route: "/knowledge", groups: ["knowledge.reader"], sequence: 41 }],
  roles: [
    { name: "Knowledge Reader", groups: ["knowledge.reader"] },
    { name: "Knowledge Author", groups: ["knowledge.author"] },
    { name: "Knowledge Manager", groups: ["knowledge.manager"] },
  ],
});
