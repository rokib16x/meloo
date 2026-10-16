# Features: CRM

Every switch and option the reference systems offer for this area, as a build checklist. The first list is read from the ERP demo's settings screen (each entry is a feature a company can turn on, with its one-line explanation); the second list, where there is one, is the ERPNext settings document. Tick an item when Meloo has it, tested. Names and one-line descriptions are the reference systems' own labels, kept so each item can be traced to its source; write the screen text in Meloo's own words when you build it. The mapping to API resources is in [../api/](../api/README.md).

Legend: `[ ]` not built, `[~]` partly, `[x]` built. Marks in the apps Meloo already has were pre-filled by matching names against what is built; confirm each one when you pick it up.


## CRM

- [ ] **Recurring Revenues**: Define recurring plans and revenues on Opportunities
- [ ] **Leads**: Add a qualification step before the creation of an opportunity

## General

- [ ] **Multi Teams**: Assign salespersons into multiple Sales Teams.
- [ ] **Membership / Partnership**: Manage members or partners. Members get levels and pricelists, partners allow lead assignment and commission plans.
- [ ] **Partners Website Page**: Display your partners on a dedicated website page.

## General

- [ ] **Predictive Lead Scoring**
- [ ] **Rule-Based Assignment**

## Lead Generation

- [ ] **Lead Enrichment**: Enrich your leads with company data based on their email addresses
- [ ] **Lead Mining**: Generate new leads based on their country, industry, size, etc.

## General

- [ ] **Visits to Leads**: Convert visitors of your website into leads and perform data enrichment based on their IP address

## From ERPNext `crm_settings`


### General

- [ ] **Campaign Naming By** (select)
- [ ] **Default Quotation Validity Days** (data)

### Lead

- [ ] **Allow Lead Duplication based on Emails** (check)
- [ ] **Auto Creation of Contact** (check)

### Opportunity

- [ ] **Close Replied Opportunity After Days** (int): Auto close Opportunity Replied after the no. of days mentioned above

### Activity

- [ ] **Carry Forward Communication and Comments** (check): All the Comments and Emails will be copied from one document to another newly created document(Lead -> Opportunity -> Quotation) throughout the CRM documents.
- [ ] **Update timestamp on new communication** (check): Update the modified timestamp on new communications received in Lead & Opportunity.
- [ ] **Enable Opportunity Creation from Contact Us** (check)

### Frappe CRM

- [ ] **Allowed Users** (table multiselect)
- [ ] **Enable Frappe CRM Data Synchronization** (check)
