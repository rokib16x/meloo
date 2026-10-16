import type { ApiField, ApiResource } from "./resource";

const T: Record<string, object> = {
  text: { type: "string" }, integer: { type: "integer" }, decimal: { type: "string", pattern: "^-?\\d+(\\.\\d+)?$", description: "Exact decimal as text" },
  money: { type: "string", pattern: "^-?\\d+(\\.\\d+)?$", description: "Exact amount as text" }, boolean: { type: "boolean" }, date: { type: "string", format: "date" },
  datetime: { type: "string", format: "date-time" }, ref: { type: "string", format: "uuid" }, json: { type: "object" },
};
const schemaOf = (f: ApiField) => ({ ...(f.type === "enum" ? { type: "string", enum: f.enum } : T[f.type]), ...(f.description ? { description: f.description } : {}), ...(f.readOnly || f.expr ? { readOnly: true } : {}) });

/** OpenAPI 3.1 for the resources the caller may use. Built from the same declaration the router serves, so it cannot drift. */
export function openApi(resources: ApiResource[], baseUrl: string): object {
  const paths: Record<string, unknown> = {};
  const schemas: Record<string, unknown> = {
    Error: { type: "object", properties: { error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" }, field: { type: "string" }, requestId: { type: "string" } }, required: ["code", "message"] } } },
  };
  const err = { description: "Error", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } };
  for (const r of resources) {
    const name = r.singular.replace(/(^|-)(\w)/g, (_, __, c: string) => c.toUpperCase());
    const props: Record<string, unknown> = { id: { type: "string", format: "uuid", readOnly: true }, type: { type: "string", readOnly: true } };
    for (const [n, f] of Object.entries(r.fields)) props[n] = schemaOf(f);
    if (r.versionField) props.version = { type: "string", readOnly: true };
    schemas[name] = { type: "object", properties: props, required: ["id", ...Object.entries(r.fields).filter(([, f]) => f.required).map(([n]) => n)] };
    const ref = { $ref: `#/components/schemas/${name}` };
    const one = { "200": { description: r.title, content: { "application/json": { schema: { type: "object", properties: { data: ref } } } } }, "404": err, "403": err };
    const queryParams = [
      { name: "q", in: "query", schema: { type: "string" } }, { name: "sort", in: "query", schema: { type: "string" }, description: `Default ${r.defaultSort}` },
      { name: "fields", in: "query", schema: { type: "string" } }, { name: "expand", in: "query", schema: { type: "string" } },
      { name: "page", in: "query", schema: { type: "integer", default: 1 } }, { name: "pageSize", in: "query", schema: { type: "integer", default: 25, maximum: 200 } },
      { name: "filter[field][op]", in: "query", schema: { type: "string" }, description: "Operators: eq, ne, gt, gte, lt, lte, in, nin, like, null, between" },
    ];
    paths[`/api/v1/${r.name}`] = {
      get: { summary: `List ${r.title.toLowerCase()}`, tags: [r.name], parameters: queryParams, responses: { "200": { description: "A page", content: { "application/json": { schema: { type: "object", properties: { data: { type: "array", items: ref }, page: { type: "integer" }, pageSize: { type: "integer" }, total: { type: "integer" } } } } } }, "400": err, "403": err } },
      ...(r.create ? { post: { summary: `Create ${r.singular}`, tags: [r.name], requestBody: { content: { "application/json": { schema: ref } } }, responses: { "201": one["200"], "422": err, "403": err } } } : {}),
    };
    paths[`/api/v1/${r.name}/{id}`] = {
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
      get: { summary: `Get ${r.singular}`, tags: [r.name], responses: one },
      ...(r.update ? { patch: { summary: `Change ${r.singular}`, tags: [r.name], requestBody: { content: { "application/json": { schema: ref } } }, responses: { ...one, "412": err, "422": err } } } : {}),
      ...(r.remove ? { delete: { summary: `Delete ${r.singular}`, tags: [r.name], responses: { "200": { description: "Deleted" }, "409": err } } } : {}),
    };
    for (const [a, def] of Object.entries(r.actions ?? {})) {
      paths[`/api/v1/${r.name}/{id}/${a}`] = {
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        post: { summary: def.description, tags: [r.name], ...(def.from ? { description: `Allowed from: ${def.from.join(", ")}` } : {}), responses: { ...one, "409": err } },
      };
    }
  }
  return {
    openapi: "3.1.0",
    info: { title: "Meloo API", version: "1.0.0", description: "Business platform API. Money and quantities are decimal strings. Send `Authorization: Bearer <token>`; use `Idempotency-Key` on writes." },
    servers: [{ url: baseUrl }],
    security: [{ bearer: [] }],
    paths,
    components: { securitySchemes: { bearer: { type: "http", scheme: "bearer" } }, schemas },
  };
}
