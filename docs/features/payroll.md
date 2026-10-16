# Features: Payroll

Every switch and option the reference systems offer for this area, as a build checklist. The first list is read from the ERP demo's settings screen (each entry is a feature a company can turn on, with its one-line explanation); the second list, where there is one, is the ERPNext settings document. Tick an item when Meloo has it, tested. Names and one-line descriptions are the reference systems' own labels, kept so each item can be traced to its source; write the screen text in Meloo's own words when you build it. The mapping to API resources is in [../api/](../api/README.md).

Legend: `[ ]` not built, `[~]` partly, `[x]` built. Marks in the apps Meloo already has were pre-filled by matching names against what is built; confirm each one when you pick it up.


## Payroll

- [ ] **Contract Expiration Notice Period**
- [ ] **Work Permit Expiration Notice Period**
- [ ] **YTD Reset Date**
- [ ] **First Payrun Date**: Choose the date when you plan to start using ERP for your Payroll.
- [ ] **Send payslips to employees**: Define when payslips are printed and sent to employees
- [ ] **Payroll Closing Date**: Choose a company closing date for your monthly payruns.

## Accounting

- [ ] **Payroll SEPA**: Create SEPA payment
- [ ] **Anonymize Journal Entries**: Enable this option to merge journal entries when processing a payrun, so individual employee amount are not distinguishable in accounting. This also disables the pay button on individual payslips.

## Time Off

- [ ] **Deferred Time Off**: Postpone time off after payslip validation

## US Localization

- [ ] **Company Information**: Official Company Information
