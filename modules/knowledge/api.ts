import { defineResource } from "@/platform/api/resource";
import { createArticle, deleteArticle, setPublished, updateArticle, type ArticleInput } from "./service";

export const articles = defineResource({
  name: "articles", singular: "article", title: "Knowledge articles", entity: "knowledge.article", table: "kb_article", label: "title",
  fields: {
    title: { type: "text", required: true },
    body: { type: "text" },
    parentId: { type: "ref", column: "parent_id", ref: "articles" },
    seq: { type: "integer" },
    isPublished: { type: "boolean", column: "is_published", readOnly: true },
    authorId: { type: "ref", column: "author_id", readOnly: true },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.title", "r.body"], defaultSort: "title", versionField: "updated_at",
  events: ["created", "updated", "published", "unpublished", "deleted"],
  create: (ctx, b) => createArticle(ctx, b as ArticleInput),
  update: (ctx, id, b) => updateArticle(ctx, id, b as Partial<ArticleInput>),
  remove: (ctx, id) => deleteArticle(ctx, id),
  actions: {
    publish: { description: "Show to every reader", run: (ctx, id) => setPublished(ctx, id, true) },
    unpublish: { description: "Make a draft again", run: (ctx, id) => setPublished(ctx, id, false) },
  },
});
