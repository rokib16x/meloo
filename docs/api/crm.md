# API: CRM

Leads, opportunities, stages, reasons.

Conventions (paths, filters, paging, errors, actions, webhooks) are in [../12-api-spec.md](../12-api-spec.md). Every resource below lists the **ERP model** and **ERPNext document type** it corresponds to, the **fields** to expose (our camelCase name, type, required, what it points to), the **actions** that change state, and whether **Meloo has the app and the API today**. Field lists come from the live demo and the ERPNext source and are the starting point for each resource's schema; trim and rename in the module's own service, never copy their wording.

## `/api/v1/leads`: Lead / opportunity

- ERP: `crm.lead` · ERPNext: `Lead`, `Opportunity`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/leads/{id}/convert`, `POST /api/v1/leads/{id}/win`, `POST /api/v1/leads/{id}/lose`, `POST /api/v1/leads/{id}/restore`, `POST /api/v1/leads/{id}/schedule-meeting`, `POST /api/v1/leads/{id}/new-quotation`, `POST /api/v1/leads/{id}/merge`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `type` | enum | yes | lead, opportunity |
| `active` | boolean |  |  |
| `city` | text |  |  |
| `contactName` | text |  |  |
| `countryId` | ref |  | `res.country` |
| `dateDeadline` | date |  |  |
| `description` | html |  |  |
| `emailFrom` | text |  |  |
| `eventId` | ref |  | `event.event` |
| `eventLeadRuleId` | ref |  | `event.lead.rule` |
| `expectedRevenue` | money |  |  |
| `function` | text |  |  |
| `langId` | ref |  | `res.lang` |
| `leadMiningRequestId` | ref |  | `crm.iap.lead.mining.request` |
| `lostReasonId` | ref |  | `crm.lost.reason` |
| `contactId` | ref |  | `res.partner` |
| `partnerName` | text |  |  |
| `phone` | text |  |  |
| `priority` | enum |  | 0, 1, 2, 3 |
| `probability` | decimal |  |  |
| `recurringPlan` | ref |  | `crm.recurring.plan` |
| `recurringRevenue` | money |  |  |
| `referred` | text |  |  |
| `revealId` | text |  |  |
| `stageId` | ref |  | `crm.stage` |
| `stageOrStateId` | ref |  | `res.country.state` |
| `street` | text |  |  |
| `street2` | text |  |  |
| `teamId` | ref |  | `crm.team` |
| `ownerId` | ref |  | `res.users` |
| `website` | text |  |  |
| `zip` | text |  |  |
| `calendarEventIds` | list |  | `calendar.event` |
| `orderIds` | list |  | `sale.order` |
| `projectIds` | list |  | `project.project` |
| `registrationIds` | refs |  | `event.registration` |
| `rentalOrderIds` | list |  | `sale.order` |
| `tagIds` | refs |  | `crm.tag` |
| `visitorIds` | refs |  | `website.visitor` |
| `automatedProbability` (read-only) | decimal |  |  |
| `dayClose` (read-only) | decimal |  |  |
| `dayOpen` (read-only) | decimal |  |  |
| `daysExceedingClosing` (read-only) | decimal |  |  |
| `daysToConvert` (read-only) | decimal |  |  |

_Showing 45 of 52 stored fields; the rest are computed or technical._

**ERPNext `Lead`**: `status`* (select), `naming_series` (select), `lead_name` (data), `company_name` (data), `email_id` (data), `lead_owner` (link→User), `salutation` (link→Salutation), `gender` (link→Gender), `customer` (link→Customer), `phone` (data), `mobile_no` (data), `fax` (data), `type` (select), `market_segment` (link→Market Segment), `industry` (link→Industry Type), `request_type` (select), `company` (link→Company), `website` (data), `territory` (link→Territory), `unsubscribed` (check), `blog_subscriber` (check), `language` (link→Language), `first_name` (data), `middle_name` (data), `last_name` (data), `no_of_employees` (select), `whatsapp_no` (data), `phone_ext` (data) … 13 more
(`*` = required.)

**ERPNext `Opportunity`**: `naming_series`* (select), `opportunity_from`* (link→DocType), `party_name`* (dynamic link), `status`* (select), `company`* (link→Company), `transaction_date`* (date), `opportunity_type` (link→Opportunity Type), `order_lost_reason` (small text), `expected_closing` (date), `currency` (link→Currency), `opportunity_amount` (currency), `sales_stage` (link→Sales Stage), `probability` (percent), `items` (table→Opportunity Item), `territory` (link→Territory), `customer_group` (link→Customer Group), `contact_person` (link→Contact), `contact_display` (small text), `contact_email` (data), `contact_mobile` (data), `amended_from` (link→Opportunity), `lost_reasons` (table multiselect), `first_response_time` (duration), `language` (link→Language), `base_opportunity_amount` (currency), `base_total` (currency), `total` (currency), `conversion_rate` (float) … 18 more
(`*` = required.)


## `/api/v1/crm-stages`: Pipeline stage

- ERP: `crm.stage` · ERPNext: `Sales Stage`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `fold` | boolean |  |  |
| `requirements` | text |  |  |
| `rottingThresholdDays` | integer |  |  |
| `teamIds` | refs |  | `crm.team` |

**ERPNext `Sales Stage`**: `stage_name` (data)
(`*` = required.)


## `/api/v1/lost-reasons`: Lost reason

- ERP: `crm.lost.reason` · ERPNext: `Opportunity Lost Reason`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `active` | boolean |  |  |

**ERPNext `Opportunity Lost Reason`**: `lost_reason` (data)
(`*` = required.)


## `/api/v1/crm-tags`: Pipeline tag

- ERP: `crm.tag` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |


## `/api/v1/campaigns`: Campaign

- ERP: `crm.lead` · ERPNext: `Campaign`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `type` | enum | yes | lead, opportunity |
| `active` | boolean |  |  |
| `city` | text |  |  |
| `contactName` | text |  |  |
| `countryId` | ref |  | `res.country` |
| `dateDeadline` | date |  |  |
| `description` | html |  |  |
| `emailFrom` | text |  |  |
| `eventId` | ref |  | `event.event` |
| `eventLeadRuleId` | ref |  | `event.lead.rule` |
| `expectedRevenue` | money |  |  |
| `function` | text |  |  |
| `langId` | ref |  | `res.lang` |
| `leadMiningRequestId` | ref |  | `crm.iap.lead.mining.request` |
| `lostReasonId` | ref |  | `crm.lost.reason` |
| `contactId` | ref |  | `res.partner` |
| `partnerName` | text |  |  |
| `phone` | text |  |  |
| `priority` | enum |  | 0, 1, 2, 3 |
| `probability` | decimal |  |  |
| `recurringPlan` | ref |  | `crm.recurring.plan` |
| `recurringRevenue` | money |  |  |
| `referred` | text |  |  |
| `revealId` | text |  |  |
| `stageId` | ref |  | `crm.stage` |
| `stageOrStateId` | ref |  | `res.country.state` |
| `street` | text |  |  |
| `street2` | text |  |  |
| `teamId` | ref |  | `crm.team` |
| `ownerId` | ref |  | `res.users` |
| `website` | text |  |  |
| `zip` | text |  |  |
| `calendarEventIds` | list |  | `calendar.event` |
| `orderIds` | list |  | `sale.order` |
| `projectIds` | list |  | `project.project` |
| `registrationIds` | refs |  | `event.registration` |
| `rentalOrderIds` | list |  | `sale.order` |
| `tagIds` | refs |  | `crm.tag` |
| `visitorIds` | refs |  | `website.visitor` |
| `automatedProbability` (read-only) | decimal |  |  |
| `dayClose` (read-only) | decimal |  |  |
| `dayOpen` (read-only) | decimal |  |  |
| `daysExceedingClosing` (read-only) | decimal |  |  |
| `daysToConvert` (read-only) | decimal |  |  |

_Showing 45 of 52 stored fields; the rest are computed or technical._

**ERPNext `Campaign`**: `campaign_name`* (data), `naming_series` (select), `campaign_schedules` (table→Campaign Email Schedule), `description` (text)
(`*` = required.)

