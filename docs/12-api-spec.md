# The Meloo API: one contract for every app

Goal: anything a person can do on screen, a program can do over HTTP, with the same permissions, the same validation and the same audit trail. Companies can build their own integrations, and tools written for ERP or ERPNext can talk to Meloo with little change.

Related files: [docs/api/](api/README.md) (every resource, its fields, states and actions, 165 in total), [docs/features/](features/) (every option each app should offer, 600+ items), [09-feature-spec](09-feature-spec.md), [10-screen-catalogue](10-screen-catalogue.md).

Built so far (v1): the declared-resource engine (sections 3 to 6 and 9, without cursors and OAuth) serving `contacts`, `products`, `product-categories`, `units` and `quotations` with list, filter, sort, paging, fields, expand, count, aggregate, create, patch, delete, actions, batch, idempotency keys, If-Match versions, `/meta/resources` and `/openapi.json`; plus `GET /api/v1/stock`, signed webhooks for 8 events, CSV export, and file upload and download. Tokens can be limited to areas (the first part of an entity name: `sales`, `crm`, `hr`...; resources outside them answer 404), and `GET /api/v1/events?after=<id|latest>&limit=&type=<prefix>` serves the change feed: one event per record created, changed or deleted (`contacts.party.created`, `.updated` with the field names, `.deleted`), oldest first, filtered to what the token's person may read, with `next` and `hasMore` for continuing (30 days are kept). Declarations live in `modules/<module>/api.ts` and are listed in `modules/api.ts`. The rest of this document is the plan.

## 1. Principles

1. **Same rules as the screens.** Every call runs as the token's owner through the module's `service.ts`, so role checks, outlet scope, record rules, field rules (cost hidden without `view_cost`), numbering, period locks and the audit log all apply. The API never reaches around a service.
2. **One shape for every resource.** Collections, filters, paging, expansion, actions and errors behave identically across apps, so a client written for invoices works for tickets.
3. **Declared, not hand-written.** A module declares its resources once (fields, filters, actions, events) and the platform serves REST, the OpenAPI document, the compatibility facades, webhooks and the contract tests from that declaration.
4. **Exact numbers.** Money and quantities are decimal strings (`"1250.50"`), never JSON numbers. Dates are ISO 8601 (`2026-10-16`, `2026-10-16T14:07:00Z`). Ids are UUIDs. Enums are lower-case snake words.
5. **Safe to retry.** Writes accept an `Idempotency-Key`; actions are state-checked; webhooks carry an event id.
6. **Boring and predictable.** JSON only, UTF-8, camelCase keys, plural kebab-case collection names, no surprises between versions.

## 2. Authentication and access

| Item | Design |
|---|---|
| Token | `Authorization: Bearer mlo_<companyId>.<secret>` (exists). Stored hashed; shown once. |
| Scopes | Today `read` or `write`. Add per-area scopes: `read:sales`, `write:sales`, `read:accounting`, `reports`, `admin` (combine freely). A token never exceeds its owner's own permissions; scopes only narrow. |
| Owner | Each token acts as one user (a service user is the usual choice). Deactivating the user kills the token at once (exists). |
| Expiry and rotation | Optional `expiresAt`; `POST /api/v1/api-tokens/{id}/rotate` returns a new secret and keeps the old valid for a grace period (default 24 h). |
| Network | Optional IP allowlist per token. |
| OAuth 2 | Client-credentials grant is built: `POST /api/oauth/token` (form-encoded, client id and secret in the body or an HTTP Basic header) returns a bearer token that lasts an hour, narrower scopes allowed, never wider; a client acts as the administrator who made it. Clients are made and revoked under Settings, API and webhooks; revoking ends the tokens it issued. Token requests are rate limited per client. Authorization-code with PKCE comes later, so a person can grant an app limited scopes without sharing a password. |
| Rate limit | 600 requests per minute per person (exists) with `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `Retry-After`. Heavy endpoints (reports, exports) have their own lower limit. |
| CORS | Off by default; per-company list of allowed origins for browser integrations. |
| Tenancy | The company id is inside the token. There is no way to name another company in a request. |

## 3. Resources and URLs

```
GET    /api/v1/{resource}                 list (filter, sort, page, fields, expand)
POST   /api/v1/{resource}                 create (201 + the record)
GET    /api/v1/{resource}/{id}            one record
PATCH  /api/v1/{resource}/{id}            change some fields
DELETE /api/v1/{resource}/{id}            delete or archive (see below)
POST   /api/v1/{resource}/{id}/{action}   state change: confirm, post, cancel, ...
GET    /api/v1/{resource}/{id}/lines      nested rows of a document (also PUT to replace)
POST   /api/v1/{resource}/batch           up to 100 creates/changes/actions in one call
GET    /api/v1/{resource}/aggregate       sums, counts and averages grouped by fields
GET    /api/v1/{resource}/count           how many match a filter
GET    /api/v1/{resource}/{id}/events     notes, changes, planned activities (the conversation)
POST   /api/v1/{resource}/{id}/notes      add a note
POST   /api/v1/{resource}/{id}/files      attach a file (multipart)
```

The full list of resources, with fields and actions, is in [api/README.md](api/README.md). Names follow the screens (`/quotations`, `/journal-entries`, `/leads`, `/tickets`).

**Records.** `{ "id": "…", "type": "quotation", "number": "SO-00042", "status": "confirmed", ...fields, "createdAt": "…", "updatedAt": "…", "version": 7 }`

**References.** A pointer to another record is its id (`"customerId": "…"`). Ask for the name and a few fields with `expand=customer`: it then appears as `"customer": { "id": "…", "name": "Burger Barn" }` next to the id. Lists of ids use `…Ids`.

**Documents with lines.** Lines are an array on the document (`"lines": [{ "productId", "qty", "unitPrice", "discountPct", "taxRate" }]`). On `PATCH`, sending `lines` replaces the lines of a draft; to change one row send `lines` entries with their `id` and `PATCH` semantics via `PATCH …/lines/{lineId}`. Section and note rows (`{ "kind": "section", "text": "…" }`) sit in the same array. Once a document leaves draft the lines are frozen and the database refuses changes, as on screen.

**Delete.** Drafts are deleted. Posted or used records cannot be deleted: the call returns `409 locked` and the right way is the action (`cancel`, `reverse`, `archive`).

**Optimistic concurrency.** Every record has a `version`. `PATCH` and actions accept `If-Match: <version>`; a stale value returns `412 version_conflict` with the current record.

## 4. Listing: filters, sorting, paging, fields

| Parameter | Meaning |
|---|---|
| `q=text` | Search the resource's declared search fields (number, name, reference, partner name). |
| `filter[field]=value` | Equals. Operators: `filter[total][gte]=100`, `[lte]`, `[gt]`, `[lt]`, `[ne]`, `[in]=a,b`, `[nin]`, `[like]=%kebab%`, `[null]=true`, `[between]=2026-01-01,2026-01-31`. Repeats on the same field AND together. |
| `filter[any]=...` | OR groups: `or[0][status]=draft&or[1][status]=confirmed`. |
| `filters=<json>` | A JSON list for programs: `[["status","in",["draft","confirmed"]],["total",">=","100"]]` (same operators as Frappe's list filters, see §13). |
| `domain=<json>` | ERP-style prefix domain for the compatibility facade: `["|",["status","=","draft"],["status","=","sent"]]`. |
| `sort=-orderDate,number` | Leading `-` is descending. Default is declared per resource. |
| `fields=id,number,total` | Return only these keys. Nested: `fields=id,lines(productId,qty)`. |
| `expand=customer,lines.product` | Add the named records beside their ids (one level per name, max 3 names). |
| `page`, `pageSize` | Page numbers (default 1, size 25, max 200). |
| `cursor` | For big exports: opaque, stable under inserts. Response carries `nextCursor`. |
| `include=archived` | Include archived records. |
| `outlet=<id>` | Narrow to one outlet (still limited by the token's scope). |

List response: `{ "data": [...], "page": 1, "pageSize": 25, "total": 312, "nextCursor": null }`.

**Aggregates.** `GET /api/v1/quotations/aggregate?groupBy=customerId,month(orderDate)&measures=sum(total),count&filter[status][in]=confirmed,delivered` returns `{ "data": [{ "customerId": "…", "month": "2026-10", "sum_total": "28850.00", "count": 3 }] }`. Money is summed in the database. Group by a date part with `day()`, `week()`, `month()`, `quarter()`, `year()`.

## 5. Writes, actions and idempotency

- **Create/patch** validate in the service (zod) and return the saved record. Unknown fields are an error, not silently dropped.
- **Actions** are verbs on one record: `POST /api/v1/quotations/{id}/confirm`. Body is the action's own input (for example `{ "locationId": "…" }`). The response is the record after the action. An action that is not allowed in the current status returns `409 invalid_state` naming the current status and the allowed actions. Action lists per resource are in [api/](api/README.md).
- **Batch**: `POST /api/v1/{resource}/batch` with `{ "operations": [{ "op": "create|patch|action", "id"?, "action"?, "body": {…} }], "atomic": true }`. Each operation is applied on its own and reported in the result list; atomic (all-or-nothing) batches are planned and currently refused with 422.
- **Idempotency**: send `Idempotency-Key: <uuid>` on any `POST`/`PATCH`; the first result is stored for 24 h and returned again on a retry with the same key and body (a different body with the same key returns `422 idempotency_mismatch`). The till already does this with `clientId`; the API generalises it.
- **Long work** (reports, big imports, statement runs) returns `202` with `{ "job": { "id", "status": "queued" } }`; poll `GET /api/v1/jobs/{id}` or subscribe to `job.finished`.

## 6. Errors

One shape: `{ "error": { "code": "invalid_state", "message": "…", "field": "lines[2].qty"?, "details": {…}? , "requestId": "…" } }`. `message` is safe to show to a person.

| HTTP | `code` | When |
|---|---|---|
| 400 | `bad_request` | Not JSON, wrong types, unknown field or parameter |
| 401 | `unauthenticated` | Missing, wrong, revoked or expired token (`WWW-Authenticate: Bearer`) |
| 403 | `forbidden` | The token's owner or scope may not do this; `read_only_token` for a write with a read token |
| 404 | `not_found` | No such record, or one the owner may not see (the two look the same) |
| 409 | `invalid_state` / `locked` / `duplicate` | Wrong status for the action; posted or period-locked; unique clash |
| 412 | `version_conflict` | `If-Match` did not match |
| 422 | `validation` | A business rule or field rule failed (`UserError` text) |
| 429 | `rate_limited` | Slow down; see `Retry-After` |
| 500 | `internal` | Nothing was changed; `requestId` for support |

## 7. Events and webhooks

Every resource emits events by the same names: `<resource-singular>.<verb>`: `quotation.created`, `quotation.confirmed`, `invoice.posted`, `payment.confirmed`, `lead.won`, `ticket.closed`, `stock.move`. Verbs are `created`, `updated`, `deleted` plus each action in the past tense. Existing events (`invoice.posted`, `invoice.cancelled`, `stock.move`, `pos.order.paid`, `pos.session.closed`, `rest.tab.paid`, `interior.quote.accepted`, `vehicle.created`) keep working.

- **Subscribe**: `POST /api/v1/webhooks` `{ "url", "events": ["quotation.confirmed", "invoice.*"], "secret"? }`; also in Settings.
- **Delivery**: `POST` with headers `Meloo-Event`, `Meloo-Event-Id`, `Meloo-Timestamp`, `Meloo-Signature: sha256=<hmac of "timestamp.body">` (exists), body `{ "id", "event", "createdAt", "companyId", "data": <the record, or its id and changed fields> }`. Retries with backoff for 3 days; private network addresses are refused (exists).
- **Replay and inspect**: `GET /api/v1/webhooks/{id}/deliveries`, `POST …/deliveries/{id}/redeliver`.
- **No server to receive calls?** `GET /api/v1/events?since=<cursor>&type=quotation.*` returns an ordered event feed for polling, with a cursor that never skips.

## 8. Files, import, export, reports

- **Files**: `POST /api/v1/{resource}/{id}/files` (multipart; same type allow-list, size limit, scan as the screen), `GET /api/files/{id}`, `DELETE`.
- **Import**: `POST /api/v1/imports/{resource}` with a CSV, `?dryRun=true` returns what would happen row by row; `POST …/{importId}/commit`. Upsert by `externalId` (any client-side id, stored per record and unique per resource) so syncs are repeatable.
- **Export**: `GET /api/v1/{resource}?format=csv` (same filters; streaming).
- **Reports**: `GET /api/v1/reports/{name}?from=&to=&…` returns rows plus column definitions (`trial-balance`, `balance-sheet`, `profit-and-loss`, `aged-receivable`, `partner-ledger`, `stock-valuation`, `sales-analysis`, …). Every row carries the filter that opens its entries so a client can drill down. `format=csv|xlsx|pdf` for downloads; long ones return a job.

## 9. Discovery

- `GET /api/v1/meta/resources` lists resources the token may use; `GET /api/v1/meta/resources/{name}` returns fields (type, required, read-only, choices, reference target), filters, sortable fields, states, actions with their input schemas, events, and the permission each needs.
- `GET /api/v1/openapi.json` is an OpenAPI 3.1 document built from the same declaration, filtered to the caller's permissions. SDKs (TypeScript first) are generated from it.
- Custom fields a company added appear in `meta` and in records under `custom: { key: value }`.

## 10. Versioning

Path version `v1`. Within a version only additions: new resources, optional fields, new enum values, new events. Breaking changes ship as `v2` side by side for at least 12 months with a `Deprecation` and `Sunset` header on the old routes. Clients must ignore unknown fields and unknown enum values.

## 11. How it is built

Each module adds an `api` block to its manifest next to `entities`:

```ts
api: {
  resources: [{
    name: "quotations", entity: "sales.order", service: "sales/service",
    fields: { /* camelCase name -> { column, type, required, readOnly, ref, enum } */ },
    search: ["number", "customer.name"], sort: "-orderDate",
    lines: { name: "lines", entity: "sales.order.line" },
    actions: { confirm: { service: "confirmSalesOrder", from: ["draft"], permission: "sales.order.confirm" } },
    events: ["created", "confirmed", "cancelled"],
  }],
}
```

A generic router in `src/app/api/v1/[...path]/route.ts` reads the catalogue and serves every declared resource by calling the module's service functions inside `withTenant`. The same declaration feeds: the OpenAPI generator, the `meta` endpoints, the filter parser (compiled to parameterised SQL, never string-built), the event emitter, the compatibility facades and a **contract test** per resource (create, read, patch, list with each filter, each action from each status, permission denial, field redaction, idempotent retry, webhook delivery). The current hand-written routes (`products`, `contacts`, `stock`) become declarations and keep their paths.

Build order: (1) router, declaration format, list/filter/sort/paging/fields/expand, errors, `meta`, OpenAPI; (2) writes, actions, batch, idempotency, optimistic concurrency; (3) events feed, webhook patterns, delivery log and replay; (4) declare the apps already built (contacts, products, sales, purchase, inventory, billing and accounting, POS); (5) import and reports endpoints; (6) the compatibility facades; (7) per-area scopes and OAuth; (8) declare each new app as it is built, so every app ships with its API.

## 12. Definition of done for a resource

Declared with every field in [api/](api/README.md) it should have; list filters tested; each action tested from each status; permission and outlet scope tested; field redaction tested; at least one webhook event; appears in `meta` and OpenAPI; CSV import and export where the data is bulk; documented example request and response.

## 13. Compatibility with ERP and ERPNext clients

Integrations built for the two big systems should work against Meloo with a changed base URL and token. These facades are thin translators over the same services, so permissions and validation do not change. They are optional per company and read the model and document names from [api/](api/README.md).

### 13.1 Frappe / ERPNext style (`/api/compat/frappe`)

| Frappe call | Meloo behaviour |
|---|---|
| `GET /api/resource/{DocType}` with `fields=["name","grand_total"]`, `filters=[["status","=","Draft"]]` or `{"status":"Draft"}`, `or_filters`, `order_by="modified desc"`, `limit_start`, `limit_page_length` | `GET /api/v1/{resource}` with mapped names and operators. Response `{ "data": [...] }`. Operators: `= != > < >= <= like not like in not in between is`. |
| `GET /api/resource/{DocType}/{name}` | Record by number (`SO-00042`) or id. |
| `POST /api/resource/{DocType}` | Create; document types with child tables accept the table as an array (`items` becomes `lines`). |
| `PUT /api/resource/{DocType}/{name}` | `PATCH`. |
| `DELETE /api/resource/{DocType}/{name}` | `DELETE` (drafts only). |
| `POST /api/method/frappe.client.submit` / `cancel` | The document's `post` / `confirm` / `cancel` action, chosen by resource. `docstatus` 0, 1, 2 is returned as a read-only field mapped from status. |
| `GET /api/method/frappe.client.get_count` | `…/count`. |
| `GET /api/method/frappe.client.get_list` | list as above. |
| Auth `Authorization: token <key>:<secret>` | Accepted: the key is the token id, the secret the token secret. |

Field names are mapped with a per-resource alias table (`grand_total` to `total`, `customer` to `customerId`). Unmapped fields are reported in a `_unmapped` array instead of failing, so a connector can see what is missing.

### 13.2 ERP style (`/api/compat/erp`)

the ERP's external API is a single "call this method on this model" endpoint. Meloo accepts both the current JSON-2 form and legacy JSON-RPC `call_kw`:

| ERP call | Meloo behaviour |
|---|---|
| `POST /json/2/{model}/{method}` body `{ "ids": [...], "domain": [...], "fields": [...], "limit", "offset", "order", "context" }`, header `Authorization: Bearer <key>` | Routed to the resource whose ERP model is `{model}`. |
| `search_read`, `search`, `read`, `search_count`, `fields_get`, `name_search`, `name_get` | Translated to list, get, count and `meta`. Domains (prefix notation, `&`, `|`, `!`; operators `= != > < >= <= like ilike in not in child_of =like`) are compiled to the same safe filter tree as §4. |
| `read_group(domain, fields, groupby)` | `…/aggregate`. |
| `create(vals)`, `write(ids, vals)`, `unlink(ids)` | Create, patch, delete. Many2one values are ids; one2many and many2many commands `[0,0,{}]`, `[1,id,{}]`, `[2,id]`, `[6,0,[ids]]` are honoured for `lines` and tags. |
| Workflow buttons (`action_confirm`, `action_post`, `button_validate`, `action_cancel`, …) | The mapped action of the resource, with the names listed in each [api/](api/README.md) section's "Actions" line. |
| `POST /jsonrpc` `{ "method": "call", "params": { "service": "object", "method": "execute_kw", "args": [db, uid, key, model, method, args, kwargs] } }` | Same dispatch (legacy clients such as `xmlrpc` wrappers). `db` is the company name; `uid` and key are the token. |

As with the Frappe facade, fields without a Meloo counterpart are listed in the response under `_unmapped`; the ERP field names in each resource's table are the mapping source.

### 13.3 What cannot be matched

Server-side Python or JavaScript run from the API, the ERP's `ir.actions.server` and Frappe's server scripts, raw SQL, report builders by code, arbitrary methods on arbitrary models. Meloo offers automation rules, webhooks and the declared actions instead.

## 14. Security notes

- All filters, sorts and `fields` values are whitelisted against the declaration; nothing from a request reaches SQL as text.
- Responses are `Cache-Control: private, no-store`.
- Tokens, secrets and signatures are never logged; request ids are.
- Webhook targets are checked against private ranges on every delivery, not only when saved.
- Upload type, size and content are checked as on screen; downloads are served with the right type and `Content-Disposition`.
- Every write records the token id in the audit log (`actor`, `via: api`, token name) so a company can see what an integration did.
