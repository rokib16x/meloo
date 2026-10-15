# Comparison with the ERP's apps

Meloo borrows the *structure* of ERP (core apps, glue modules, roles), not its code. This page lists what the ERP's main apps do, what Meloo has, and what is still missing. "Done" means built, tested and in the menus.

## Accounting and invoicing

| ERP feature | Meloo |
|---|---|
| Chart of accounts, journals, double-entry ledger, posted entries immutable, period lock | Done |
| Customer invoices, supplier bills, credit and debit notes, payments, allocation | Done |
| Payment terms | Done (named terms with days until due; no instalment splits or early-payment discounts) |
| Taxes master (named rates, sales or purchase) | Done (named rates; prices that already include tax are supported per document; no tax groups or withholding) |
| Aged receivables and payables, VAT report | Done |
| Trial balance, profit and loss, balance sheet, general ledger | Done |
| Partner ledger | Done |
| Cash flow statement | Done (direct method, by the account on the other side) |
| Analytic accounting (tags per business line, vehicle, project) | Done |
| Bank statement import and reconciliation | Done (CSV import, exact-amount matching; no bank feeds, no matching one statement line to several entries) |
| Recurring entries | Done |
| Budgets and budget against actual | Done (per account and month; no analytic budgets) |
| Customer follow-ups (overdue reminders) | Done (three levels by lateness, once a week at most; sent by email) |
| Fixed assets and depreciation | Done |
| Multi-currency and exchange differences | Done (invoices and payments in a foreign currency, converted at the day's rate; gain or loss booked when a payment settles at a different rate; a payment must be in the invoice's currency; no revaluation of open balances at period end) |
| Fiscal positions (tax mapping by customer) | Done (rate swaps) |
| Year-end closing entry | Done (closes calendar-style years in order; reports keep showing the closed year) |
| Batch payments | Done (pay or collect many invoices at once; no bank file export) |
| Cash rounding, cash discounts | Missing |
| Electronic invoicing formats | Missing |

## Inventory

Done: locations, lots and expiry, FEFO, moves, adjustments, reversals, valuation (average cost), landed cost, reorder points (low-stock list).
Missing: automatic purchase suggestions from reorder points, putaway and removal rules, packages, serial numbers, barcode scanning screens for warehouse work, inventory counts by session, multi-step routes (pick, pack, ship).

## Sales and purchase

Done: quotes and orders, receipts and deliveries glue, invoicing glue, approvals by amount.
Missing: quotation templates and e-signature, optional lines and upsells, price lists on sales orders (they exist on the till), blanket orders, vendor price lists, request for quotation comparison, drop shipping.

## Point of sale, restaurant, retail, pharmacy

Done: registers and shifts, cash control, refunds with exact pro-rata amounts, tables and tabs, kitchen tickets, recipes, price lists, promotions, loyalty points, barcodes and packs, batch and expiry sales, prescription items.
Missing: offline selling, customer display, split payments by item, coupons and gift cards, loyalty points redeemed at the till, receipt printer drivers (browser print only).

## Platform

Done: roles and permissions, record rules, field rules, audit log, two-factor, password reset and invitations, API tokens and webhooks, custom fields, files, approvals, background jobs, translations (English, Bangla), CSV import and export, printing.
Missing: write access in the API, a customer portal, e-signature, a spreadsheet-style pivot and dashboard builder, scheduled report emails, mail templates editable in the app.
