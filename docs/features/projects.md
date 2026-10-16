# Features: Project

Every switch and option the reference systems offer for this area, as a build checklist. The first list is read from the ERP demo's settings screen (each entry is a feature a company can turn on, with its one-line explanation); the second list, where there is one, is the ERPNext settings document. Tick an item when Meloo has it, tested. Names and one-line descriptions are the reference systems' own labels, kept so each item can be traced to its source; write the screen text in Meloo's own words when you build it. The mapping to API resources is in [../api/](../api/README.md).

Legend: `[ ]` not built, `[~]` partly, `[x]` built. Marks in the apps Meloo already has were pre-filled by matching names against what is built; confirm each one when you pick it up.


## Tasks Management

- [ ] **Project Stages**: Track the progress of your projects

## Time Management

- [ ] **Timesheets**: Track time spent on projects and tasks

## From ERPNext `projects_settings`


### Timesheets

- [ ] **Ignore User Time Overlap** (check)
- [ ] **Ignore Employee Time Overlap** (check)
- [ ] **Fetch Timesheet in Sales Invoice** (check): Enabling the check box will fetch timesheet on select of a Project in Sales Invoice
