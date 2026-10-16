# API: Helpdesk

Tickets, teams, SLA.

Conventions (paths, filters, paging, errors, actions, webhooks) are in [../12-api-spec.md](../12-api-spec.md). Every resource below lists the **ERP model** and **ERPNext document type** it corresponds to, the **fields** to expose (our camelCase name, type, required, what it points to), the **actions** that change state, and whether **Meloo has the app and the API today**. Field lists come from the live demo and the ERPNext source and are the starting point for each resource's schema; trim and rename in the module's own service, never copy their wording.

## `/api/v1/tickets`: Ticket

- ERP: `helpdesk.ticket` · ERPNext: `Issue`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/tickets/{id}/assign`, `POST /api/v1/tickets/{id}/close`, `POST /api/v1/tickets/{id}/reopen`, `POST /api/v1/tickets/{id}/merge`, `POST /api/v1/tickets/{id}/convert-to-task`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `kanbanState` | enum | yes | normal, done, blocked |
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `avgResponseHours` | decimal |  |  |
| `closeDate` | datetime |  |  |
| `description` | html |  |  |
| `firstResponseHours` | decimal |  |  |
| `oldestUnansweredCustomerMessageDate` | datetime |  |  |
| `partnerCompanyName` | text |  |  |
| `partnerEmail` | text |  |  |
| `contactId` | ref |  | `res.partner` |
| `partnerName` | text |  |  |
| `partnerPhone` | text |  |  |
| `priority` | enum |  | 0, 1, 2, 3 |
| `saleOrderId` | ref |  | `sale.order` |
| `stageId` | ref |  | `helpdesk.stage` |
| `teamId` | ref |  | `helpdesk.team` |
| `totalResponseHours` | decimal |  |  |
| `ownerId` | ref |  | `res.users` |
| `embeddingIds` | list |  | `ai.embedding` |
| `slaIds` | refs |  | `helpdesk.sla` |
| `slaStatusIds` | list |  | `helpdesk.sla.status` |
| `tagIds` | refs |  | `helpdesk.tag` |
| `closeHours` (read-only) | decimal |  |  |
| `embeddingStatus` (read-only) | enum |  | processing, indexed, dirty, failed |
| `slaDeadlineHours` (read-only) | decimal |  |  |

**ERPNext `Issue`**: `subject`* (data), `naming_series` (select), `customer` (link→Customer), `raised_by` (data), `status` (select), `priority` (link→Issue Priority), `issue_type` (link→Issue Type), `description` (text editor), `service_level_agreement` (link→Service Level Agreement), `response_by` (datetime), `first_responded_on` (datetime), `lead` (link→Lead), `contact` (link→Contact), `email_account` (link→Email Account), `customer_name` (data), `project` (link→Project), `company` (link→Company), `resolution_details` (text editor), `opening_date` (date), `opening_time` (time), `via_customer_portal` (check), `issue_split_from` (link→Issue), `avg_response_time` (duration), `resolution_time` (duration), `user_resolution_time` (duration), `total_hold_time` (duration), `agreement_status` (select), `first_response_time` (duration) … 2 more
(`*` = required.)


## `/api/v1/helpdesk-teams`: Helpdesk team

- ERP: `helpdesk.team` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `privacyVisibility` | enum | yes | invited_internal, internal, portal |
| `ticketSimilarityThreshold` | decimal | yes |  |
| `memberIds` | refs | yes | `res.users` |
| `active` | boolean |  |  |
| `aiAgentId` | ref |  | `ai.agent` |
| `autoAssignment` | boolean |  |  |
| `autoCloseDay` | integer |  |  |
| `autoCloseReminderDelay` | integer |  |  |
| `autoCloseTicket` | boolean |  |  |
| `autoCloseTicketReminder` | boolean |  |  |
| `description` | html |  |  |
| `publishOn` | datetime |  |  |
| `publishedDate` | datetime |  |  |
| `reminderEmailTemplateId` | ref |  | `mail.template` |
| `resourceCalendarId` | ref |  | `resource.calendar` |
| `seoName` | text |  |  |
| `ticketSimilarityTimeRange` | enum |  | 1w, 3m, 6m, 1y, forever |
| `toStageId` | ref |  | `helpdesk.stage` |
| `fromStageIds` | refs |  | `helpdesk.stage` |
| `stageIds` | refs |  | `helpdesk.stage` |
| `ticketIds` | list |  | `helpdesk.ticket` |


## `/api/v1/ticket-stages`: Ticket stage

- ERP: `helpdesk.stage` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `legendBlocked` | text | yes |  |
| `legendDone` | text | yes |  |
| `legendNormal` | text | yes |  |
| `name` | text | yes |  |
| `teamIds` | refs | yes | `helpdesk.team` |
| `active` | boolean |  |  |
| `description` | text |  |  |
| `fold` | boolean |  |  |
| `rottingThresholdDays` | integer |  |  |
| `smsTemplateId` | ref |  | `sms.template` |
| `templateId` | ref |  | `mail.template` |


## `/api/v1/sla-policies`: SLA policy

- ERP: `helpdesk.sla` · ERPNext: `Service Level Agreement`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `teamId` | ref | yes | `helpdesk.team` |
| `time` | decimal | yes |  |
| `active` | boolean |  |  |
| `criteriaDomain` | text |  |  |
| `description` | html |  |  |
| `stageId` | ref |  | `helpdesk.stage` |
| `excludeStageIds` | refs |  | `helpdesk.stage` |

**ERPNext `Service Level Agreement`**: `service_level`* (data), `holiday_list`* (link→Holiday List), `support_and_resolution`* (table→Service Day), `priorities`* (table→Service Level Priority), `document_type`* (link→DocType), `sla_fulfilled_on`* (table→SLA Fulfilled On Status), `start_date` (date), `end_date` (date), `entity` (dynamic link), `entity_type` (select), `default_service_level_agreement` (check), `default_priority` (link→Issue Priority), `pause_sla_on` (table→Pause SLA On Status), `enabled` (check), `apply_sla_for_resolution` (check), `condition` (code)
(`*` = required.)

