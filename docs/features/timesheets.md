# Features: Timesheets

Every switch and option the reference systems offer for this area, as a build checklist. The first list is read from the ERP demo's settings screen (each entry is a feature a company can turn on, with its one-line explanation); the second list, where there is one, is the ERPNext settings document. Tick an item when Meloo has it, tested. Names and one-line descriptions are the reference systems' own labels, kept so each item can be traced to its source; write the screen text in Meloo's own words when you build it. The mapping to API resources is in [../api/](../api/README.md).

Legend: `[ ]` not built, `[~]` partly, `[x]` built. Marks in the apps Meloo already has were pre-filled by matching names against what is built; confirm each one when you pick it up.


## Time Encoding

- [ ] **Project Time Unit**
- [ ] **Encoding Method**: Time unit used to record your timesheets
- [ ] **Time Rounding**: Rounding applied when tracking your time using the timer
- [ ] **Timesheets Assistant**: Automatically track your device activity and turn it into timesheets. Your data remains private.

## Timesheets Control

- [ ] **Employee Reminder**: Send a periodical email reminder to timesheets users that still have timesheets to encode
- [ ] **Approver Reminder**: Send a periodical email reminder to timesheets approvers that still have timesheets to validate

## Billing

- [ ] **Time Billing**: Sell services and invoice time spent
- [ ] **Invoicing Policy**: Timesheets taken into account when invoicing your time
- [ ] **Billable Time Targets**: Set a billable time target for each employee. Their billable time is highlighted when they fall below their target.
- [ ] **Billable Time Leaderboard**: Motivate employees with a shared leaderboard based on their billable time.

## Time Off

- [ ] **Time Off**: Generate timesheets for validated time off requests and public holidays
