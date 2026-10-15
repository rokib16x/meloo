# 06 · How everything is integrated

Short answer: **everything runs on one database, one set of core records and one ledger.**
Packs are not separate apps with their own copies of data. A pack only adds modules, screens,
roles and seed data on top of the shared core. Docs 03 to 05 split the packs for readability;
this doc is the rule that ties them together.

## The five shared spines
| Spine | One table family, used by every pack |
|---|---|
| People | `party` (customer, supplier, staff, client, patient, franchisee are *roles* on one record) |
| Items | `product` (menu item, drug, grocery item, frozen SKU, BOQ material, service are *kinds* of one record) |
| Stock | `stock_movement` with location, lot, owner, quantity; on-hand is derived |
| Money | `ledger_entry` (double-entry) with analytic tags (`business_line`, `outlet`, `vehicle`, `project`, …) |
| Documents | orders, invoices, receipts and approvals share one state machine and numbering |

Anything a pack needs beyond that goes into an **extension table** keyed by the base id
(e.g. `product_drug(product_id, generic_name, strength, schedule)`), never into a copy of the product.

## Running several packs in one company
Packs are switched on per company or outlet, and can be combined:

- **Restaurant + cafe + retail corner:** one catalog, one stock, one ledger; each outlet just uses a
  different POS layout.
- **Supershop with a pharmacy counter:** same POS and stock engine; the drug extension adds lot and
  Rx rules, and permissions restrict who can sell scheduled items.
- **Chain:** commissary (recipes + inventory + transfers) feeds outlet POS; outlet sales post to the
  ledger tagged by outlet; the franchise module reads those tags to compute royalties. No re-entry.
- **Bonton-style company:** trading, cold storage and van rental already share inventory and the
  ledger, separated only by analytic tags. Adding a restaurant or a shop later reuses the same core.
- **Interior firm:** quote → project → vendor POs and material receipts → milestone invoices; costs and
  income carry the project tag, so project profit comes from the ledger.

## End-to-end example (one transaction trail)
Frozen fries imported by a Bonton-type company and sold to a restaurant chain outlet:
1. Purchasing: PO and LC → inventory receipt creates a lot with expiry and landed cost.
2. Sales: order from the chain's central buyer → FEFO pick → delivery movement.
3. Accounting: invoice and cost of goods post once, tagged `business_line=trading`.
4. If the trip uses a freezer van: dispatch adds trip costs and crew pay, tagged to the van.
5. Reports: profit by line and by van read the same ledger lines. Nothing is exported or reconciled by hand.

## How packs stay integrated technically
- **Dependencies and glue:** packs declare `depends`; glue modules use `autoInstallWith`
  (`pos + inventory → pos_stock`, `sales + projects → sales_projects`, `coldchain + fleet-assets → van_depreciation`).
- **Events, not copies:** modules publish domain events (`stock.moved`, `invoice.posted`, `order.paid`) through
  a transactional outbox; other modules subscribe. No module reads another module's private tables directly.
- **One permission model:** the same roles and outlet scopes apply across packs.
- **One reporting layer:** reports are views over the shared spines, so any pack's data can be combined
  in a dashboard.
- **Scenario tests:** a CI suite runs cross-pack stories (import → sell → van trip → invoice; POS sale offline →
  sync → ledger) and checks the books balance.

## Boundary to be clear about
Integration is within one tenant. Two separate customers on the platform (for example Bonton and a chain that rents
its cold storage) are *not* automatically linked. They would exchange documents through an API or import/export
(a later feature), and each keeps its own books.
