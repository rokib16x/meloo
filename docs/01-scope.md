# 01 · Scope

## Goal
One product a small shop can start with in a day and a chain can grow into, without
changing systems. A business picks a **pack**, answers a short setup, and gets working
screens, roles, chart of accounts and sample data.

## Who it is for
| Segment | Examples | Pack |
|---|---|---|
| Table-service restaurant | single or few outlets | `restaurant` |
| Coffee shop / quick service | counter ordering, modifiers, loyalty | `cafe` |
| Supershop / grocery | barcode, scale items, many counters | `supershop` |
| Pharmacy | batch/expiry, generics, Rx, controlled drugs | `pharmacy` |
| Restaurant chain / franchise | KFC- or Domino's-style, HQ plus outlets | `chain` (adds to any food pack) |
| Interior / fit-out firm | BOQ quotes, phases, milestone billing | `interior` |
| Cold-chain trading and logistics | Bonton Foods: import, cold storage rental, freezer vans | `coldchain` |

## Principles
1. **Few engines, many packs.** A feature is built once as an engine and reused.
2. **Books are the truth.** Every money or stock movement posts once; reports read tags.
3. **Multi-outlet from day one.** One shop is a company with one outlet, not a special case.
4. **Configuration over code.** Custom fields, statuses and approvals are data.
5. **Works offline at the counter.** POS keeps selling when the network drops.
6. **Self-hostable.** `docker compose up` gives Postgres plus the app; no vendor lock-in.

## Non-goals (for now)
Full payroll engines, manufacturing MRP, a website builder, marketplace app store,
and country localisations beyond Bangladesh (VAT/Mushak) in the first release.

## Open decisions
- Licence (AGPL-3 vs MIT). AGPL protects an open core from closed hosted forks.
- Final product name: **Meloo** is the working choice (see [brand kit](../brand/BRAND.md)); domain and trademark checks pending.
- Languages at launch (English and Bangla assumed).
