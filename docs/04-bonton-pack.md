# 04 · Bonton pack (`coldchain`)

Source: *Bonton Foods: Odoo ERP Requirement Flow* (client notes, 14 Oct 2026). Bonton is a B2B frozen-food
supplier to restaurants with three income streams that must end in one set of books:
**trading**, **cold storage rental**, **freezer van rental**.

## Flow → engine mapping
| Bonton flow | Engines and modules | Notes |
|---|---|---|
| 1. Import and trading: PO → LC → receipt → landed cost → sale → FEFO delivery → invoice | purchasing, `lc`, inventory (lots + expiry), landed cost, sales, accounting | LC records number, bank, margin, charges. Landed cost spreads duty, freight, C&F, port charges onto lot cost. Picking is FEFO (client said FIFO; FEFO is safer with expiry) – a setting per tenant. |
| 2. Cold storage rental (client-owned stock) | inventory (owner on stock), metered-billing, sales/invoicing | Client stock lives in a separate owner location and never enters Bonton valuation. Billing by room, by kg-day, or both. |
| 3. Freezer van rental and trips | dispatch (vehicles, trips, crew pay), accounting | Drivers and helpers paid per trip; advances deducted; every line tagged to the van. |
| 4. Accounting and reporting | accounting, fixed assets, analytic tags | Bangladesh chart of accounts, VAT, monthly depreciation, profit per van and per line from tags. |

## Data model sketch (new tables this pack adds)
```
lc_account(id, po_id, lc_no, bank, margin_amt, charges_amt, opened_on, status)
landed_cost(id, receipt_id, method, lines[]) -> allocates to inventory valuation layers

storage_room(id, outlet_id, name, capacity_kg)
storage_contract(id, client_id, billing_mode: room|weight|both,
                 room_id, monthly_rent, discount_pct, rate_per_kg_day, advance_policy)
storage_daily_snapshot(date, client_id, room_id, total_kg)        -- job writes this nightly
storage_charge(id, contract_id, kind: loading|handling|other, amount, date)
storage_invoice_run(id, period, contract_id, rent, kg_day_sum, rate, extras, advance_applied, invoice_id)

vehicle(id, reg_no, capacity, purchase_cost, purchased_on, asset_id)
trip(id, vehicle_id, client_id, route, date, driver_id, helper_id, status)
trip_cost(id, trip_id, kind: fuel|toll|other, amount, paid_by)
crew_pay(id, trip_id, person_id, amount, advance_deducted, payable_entry_id)
```
Monthly invoice formula (confirmed in notes):
`rent − discount + Σ_days(kg_stored × rate_per_kg) + extra charges − advances applied`.

Every invoice line, bill and payroll payable carries analytic tags: `business_line` (trading | cold | transport),
`vehicle`, optional `cold_room`. Reports: profit per van, P&L per business line, cold-storage income per client per month,
plus standard P&L, balance sheet, receivables, payables, bank reconciliation.

## Why this pack is a good first test
It stresses the three hard engines at once: lots with expiry and owner (inventory), landed cost and analytic reporting
(accounting), and periodic metered billing. If these work for Bonton they work for pharmacy (batch/expiry) and
supershop (valuation, returns) too.

## Open questions carried over from the client notes
Edition no longer applies (we are not on Odoo), but the business questions remain:
1. How many cold rooms, and capacity each?
2. Track client items by product, or total weight only?
3. Weight rate per kg per day or per kg per month?
4. Transport pricing: per trip, km, day or month?
5. Who pays fuel, toll and driver on rented trips: Bonton or client?
6. Are vans also used for Bonton's own deliveries (charge internally)?
7. Crew pay: fixed per trip or by route/distance? Paid daily, weekly or monthly?
8. Payroll scope: full payroll or records and leave only?
9. Depreciation method and rates; existing asset register?
10. VAT on rental and transport income; Mushak forms needed?
11. Migration: current software and go-live date for opening balances.
12. One legal entity or several?

## Risks
Landed-cost allocation and daily-weight billing are where money errors hide. Build both with fixtures from real Bonton
sample months and reconcile against their manual numbers before go-live.
