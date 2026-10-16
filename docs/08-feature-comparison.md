# Comparison with the ERP's apps

Meloo borrows the *structure* of ERP (core apps, glue modules, roles), not its code. This page lists what the ERP's main apps do, what Meloo has, and what is still missing. "Done" means built, tested and in the menus.

## Accounting and invoicing

| ERP feature | Meloo |
|---|---|
| Chart of accounts, journals, double-entry ledger, posted entries immutable, period lock | Done |
| Customer invoices, supplier bills, credit and debit notes, payments, allocation | Done |
| Named payment terms | Done (days until due, or instalments such as 30% now and 70% in 30 days) |
| Early-payment cash discounts (2% off within 10 days), given as a credit note | Done |
| Taxes master, price-included prices, fiscal positions (rate swaps per customer) | Done, with withholding tax on payments (held from suppliers or by customers; no annual thresholds, no tax groups) |
| Multi-currency: documents and payments in a foreign currency, daily rates, exchange gain or loss when paid, period-end revaluation | Done |
| Aged receivables and payables, VAT report, partner ledger, cash flow, trial balance, P&L, balance sheet, general ledger | Done |
| Analytic accounting (tags per business line, vehicle, project) | Done |
| Bank statement import (CSV) and reconciliation: exact matches, automatic matching, one bank line to several entries, rules that book a line to an account (bank charges, interest) | Done (no bank feeds, no one entry to several bank lines) |
| Recurring entries, budgets against actual, year-end closing, period lock | Done |
| Customer follow-ups (overdue reminders) with editable wording | Done |
| Customer statements (opening balance, documents, running balance, emailed singly or to everyone who owes) | Done (no schedule yet) |
| Batch payments (pay or collect many invoices at once) | Done (no bank payment file export) |
| Fixed assets and depreciation | Done |
| Customer portal (invoices and what is owed) | Done (no online payment) |
| Review reports: delivered but not invoiced, received but not billed | Done |
| Electronic invoice formats, cash rounding | Missing |

## Inventory

Done: locations, lots and expiry (FEFO), serial numbers (receive, issue and count by serial), moves, adjustments, reversals, stock counts with a sheet and an apply step, valuation (average cost), landed cost, reorder points, suggested purchase orders from them (cheapest supplier for the quantity).
Done also: putaway rules. Missing: removal rules, packages and pallets, barcode scanning screens for warehouse work, multi-step routes (pick, pack, ship).

## Manufacturing

Done: bills of materials with cost roll-up, manufacturing orders (draft, confirmed, done), parts availability, consumption by earliest expiry, finished goods valued at the parts' cost, work-in-progress account. Done also: work centres with an hourly cost, operations on a bill (routing), work orders created when an order is confirmed with the time scaled to the quantity, start and finish with minutes worked, an order cannot be made until its work orders are done, cost of operations per order (shown to people who may see costs, not added to stock value), reports for work centres (planned against actual time, efficiency, cost) and production by product and month. Also by-products (extra products a bill yields, each taking a share of the parts' cost). Also a shop-floor screen (steps per work centre with a live clock, start and finish). Unbuild (taking a made order apart: its movements are reversed together, refused if the goods are gone) is done. Missing: partial production, planning boards, subcontracting, capacity planning, operation cost in stock value.

## Recruitment

Done: openings, applicants on stages, refuse and bring back, hire into People, hiring figures. Interview scorecards (rating and recommendation per interviewer, with an average) and offers (salary, draft, sent, accepted or declined) are done. Missing: job-site publishing, email gateway, talent pool.

## Planning

Done: weekly shifts, roles, publish, open shifts and claiming, clash and time-off checks, copy week, planned hours. Shift templates (a role and times, applied to a person over chosen days, skipping clashes and time off) are done. Missing: swap requests, availability, planning by project or resource.

## Payroll

Done: contracts, components, pay runs and payslips with unpaid leave, accounting entries on confirm and payment, own-payslip access. Overtime pay: a contract with a multiplier pays hours above the daily hours from attendance at the hourly rate times the multiplier. Missing: tax tables and slabs, loans and advances, payslip email, bank transfer files, end-of-service.

## Quality

Done: check points, automatic checks on goods receipts that hold the receipt back, readings with limits, accept-anyway by a manager, pass rate. Quality alerts (raised by a failed check or by hand, with stages and the root cause, corrective and preventive action needed to solve) are done. Missing: checks on production and deliveries, sampling, quality teams.

## Documents and knowledge

Done: document folders, versioned files, tags, search, trash with delay; knowledge articles with draft and publish, tree, search, favourites. Missing: share links, sign, document spreadsheets, article revisions and templates.

## Subscriptions

Done: plans, subscriptions with lines, start, pause, resume, close, scheduled invoicing with catch-up (draft or automatic posting), bill now, end dates, monthly recurring revenue. Close reasons (a list the company keeps) and a churn report per month and per reason are done. Missing: renewal and upsell quotes, charging by payment token, cohort reports.

## Sales and purchase

Done: quotes and orders, quotation templates, optional lines, price lists and promotions on quotes (shared with the till), a private link the customer opens to read and accept a quote by typing their name, supplier prices and requests for quotation compared side by side, receipts and deliveries, invoicing glue, approvals by amount.
Missing: signed (drawn) signatures, blanket orders, drop shipping.

## Point of sale, restaurant, retail, pharmacy

Done: registers and shifts, cash control, refunds with exact amounts, tables and tabs, kitchen tickets, recipes, price lists, promotions, loyalty points earned and spent at the till, gift cards (sold, spent, held as a liability), barcodes and packs, batch and expiry sales, prescription items, offline selling with safe resending, roll-printer receipts, a customer-facing second screen.
Coupons by code (optionally capped) are done. Splitting a bill by item is done on restaurant tabs (tick the items, pay them, the rest stay open). A restaurant can add a service charge (a share of the bill, as its own taxed line). Missing: refunds back onto a gift card or points.

## Platform

Done: roles and permissions, record rules, field rules (products, contacts, sales, purchase and invoice reads; every write), audit log, two-factor, password reset and invitations, API tokens (read and write) and signed webhooks, custom fields, files with an optional virus scan, approvals, background jobs, translations (English and Bangla), CSV import and export, printing, a home overview, emailed reports, editable email wording, product variants.
Every screen is translated into Bangla; only the messages that services raise are still English. Missing: a drawn signature, a pivot or dashboard builder, bank feeds.
