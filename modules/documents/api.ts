import { defineResource } from "@/platform/api/resource";
import { getRecord } from "@/platform/api/engine";
import { createDocument, deleteDocument, deleteFolder, restoreDocument, saveFolder, trashDocument, updateDocument, type DocInput } from "./service";

export const documents = defineResource({
  name: "documents", singular: "document", title: "Documents", entity: "documents.document", table: "doc_document", label: "name",
  joins: "LEFT JOIN doc_folder fo ON fo.id = r.folder_id",
  fields: {
    name: { type: "text", required: true },
    folderId: { type: "ref", column: "folder_id", ref: "document-folders" }, folderName: { type: "text", expr: "fo.name" },
    description: { type: "text" },
    tags: { type: "json", description: "A list of lower-case tags" },
    ownerId: { type: "ref", column: "owner_id", readOnly: true },
    trashedAt: { type: "datetime", column: "trashed_at", readOnly: true },
    inTrash: { type: "boolean", expr: "(r.trashed_at IS NOT NULL)" },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.name", "r.description"], defaultSort: "-createdAt", versionField: "updated_at",
  events: ["created", "updated", "trashed", "restored", "deleted"],
  create: (ctx, b) => createDocument(ctx, b as DocInput),
  update: (ctx, id, b) => updateDocument(ctx, id, b as Partial<DocInput>),
  remove: (ctx, id) => deleteDocument(ctx, id),
  actions: {
    trash: { description: "Move to the trash", run: (ctx, id) => trashDocument(ctx, id) },
    restore: { description: "Take out of the trash", run: (ctx, id) => restoreDocument(ctx, id) },
  },
});

export const documentFolders = defineResource({
  name: "document-folders", singular: "document-folder", title: "Document folders", entity: "documents.folder", table: "doc_folder", label: "name",
  fields: { name: { type: "text", required: true }, parentId: { type: "ref", column: "parent_id", ref: "document-folders" } },
  search: ["r.name"], defaultSort: "name",
  create: (ctx, b) => saveFolder(ctx, b as { name: string }),
  update: async (ctx, id, b) => saveFolder(ctx, { ...(b as object), id, name: String((b as { name?: string }).name ?? (await getRecord(ctx, documentFolders, id)).name) }),
  remove: (ctx, id) => deleteFolder(ctx, id),
});
