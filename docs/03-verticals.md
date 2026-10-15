# 03 · Verticals on shared engines

● = core to the pack, ○ = optional, blank = not used.

| Engine / module | Restaurant | Cafe | Supershop | Pharmacy | Chain | Interior | Coldchain (Bonton) |
|---|---|---|---|---|---|---|---|
| Parties (customers, suppliers, staff) | ● | ● | ● | ● | ● | ● | ● |
| Catalog (products, variants, modifiers) | ● | ● | ● | ● | ● | ● | ● |
| Inventory with lots and expiry | ○ | ○ | ● | ● | ● | ○ | ● |
| FEFO / FIFO picking | | | ○ | ● | ○ | | ● |
| Owner-tagged stock (client-owned) | | | | | | | ● |
| Recipes / bill of materials | ● | ● | | | ● | | |
| POS (counter, shifts, payments, offline) | ● | ● | ● | ● | ● | | |
| Table / floor plan, kitchen display | ● | ○ | | | ● | | |
| Barcode, scale items, price labels | | | ● | ● | | | |
| Promotions, loyalty, price lists | ○ | ● | ● | ○ | ● | | ○ |
| Sales (quote → order → invoice) | | | ○ | ○ | ○ | ● | ● |
| Purchasing, supplier bills | ● | ● | ● | ● | ● | ● | ● |
| Landed cost / LC | | | ○ | ○ | | | ● |
| Metered billing (rent, kg-day, usage) | | | | | | | ● |
| Dispatch: vehicles, trips, crew pay | | | | | ○ | | ● |
| Projects, phases, BOQ, milestone billing | | | | | | ● | |
| Reservations / appointments | ○ | | | | | ○ | |
| Delivery and online orders | ○ | ○ | ○ | ○ | ● | | ○ |
| Multi-outlet, HQ price/menu push, transfers | ○ | | ○ | ○ | ● | | ○ |
| Fixed assets and depreciation | ○ | ○ | ○ | ○ | ○ | ○ | ● |
| Accounting with analytic tags | ● | ● | ● | ● | ● | ● | ● |
| Approvals / documents | ○ | | ○ | ● | ● | ● | ○ |

## What each pack adds beyond the engines

**Restaurant** – menu with modifiers and combos, courses and fire times, split and merged bills,
tips, table status, kitchen routing per station, ingredient deduction from recipes, waste log, daily close.

**Cafe** – fast counter flow, drink customisation (size, milk, shots), loyalty and stamps,
pre-order and pickup, minimal tables. Same POS engine as restaurant with a quick-service layout.

**Supershop** – barcode and weighed items, multiple counters per shift, supplier price comparison,
reorder points, stock take, returns and exchanges, customer dues, price-change labels, promotions.

**Pharmacy** – drug master (brand, generic, strength, form), generic substitution, mandatory batch and expiry,
near-expiry alerts and FEFO, prescription capture, controlled-substance register, supplier returns for expired stock,
price and margin rules. Legal rules (licensing, record keeping) differ by country: confirm Bangladesh requirements
with a pharmacist or the regulator before release.

**Chain / franchise** (Domino's, KFC style) – outlet tree, HQ-owned menu and prices with outlet overrides,
central kitchen or commissary producing for outlets, inter-outlet transfers, franchise fees and royalties,
delivery-order dispatch and rider tracking, aggregator and online-order inbound, consolidated and per-outlet reporting,
role scopes (outlet manager vs area vs HQ).

**Interior** – leads and site visits, quote by room with material, labour and furniture lines (BOQ), design revisions
and client approvals, phase timeline, vendor and contractor purchase orders, material and site-photo tracking,
milestone invoices, client portal.

**Coldchain** – see [04-bonton-pack](04-bonton-pack.md).

## Reuse check
The same few engines cover seven business types. The heavy engines are **inventory (lots, owner, valuation)**,
**accounting (analytic tags)** and **POS (offline)**; getting these three right serves almost every pack.
