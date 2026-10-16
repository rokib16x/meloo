# API: Events

Events, tickets, registrations.

Conventions (paths, filters, paging, errors, actions, webhooks) are in [../12-api-spec.md](../12-api-spec.md). Every resource below lists the **ERP model** and **ERPNext document type** it corresponds to, the **fields** to expose (our camelCase name, type, required, what it points to), the **actions** that change state, and whether **Meloo has the app and the API today**. Field lists come from the live demo and the ERPNext source and are the starting point for each resource's schema; trim and rename in the module's own service, never copy their wording.

## `/api/v1/events`: Event

- ERP: `event.event` · ERPNext: `Event`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/events/{id}/publish`, `POST /api/v1/events/{id}/announce`, `POST /api/v1/events/{id}/cancel`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `badgeFormat` | enum | yes | A4_french_fold, A6, four_per_sheet |
| `dateBegin` | datetime | yes |  |
| `dateEnd` | datetime | yes |  |
| `dateTz` | enum | yes | Africa/Abidjan, Africa/Accra, Africa/Addis_Ababa, Africa/Algiers, Africa/Asmara, Africa/Asmera, Africa/Bamako, Africa/Bangui… |
| `name` | text | yes |  |
| `seatsLimited` | boolean | yes |  |
| `active` | boolean |  |  |
| `addressId` | ref |  | `res.partner` |
| `breadcrumbVisible` | boolean |  |  |
| `communityMenu` | boolean |  |  |
| `countryId` | ref |  | `res.country` |
| `coverProperties` | text |  |  |
| `description` | html |  |  |
| `eventTypeId` | ref |  | `event.type` |
| `eventUrl` | text |  |  |
| `footerVisible` | boolean |  |  |
| `headerVisible` | boolean |  |  |
| `introductionMenu` | boolean |  |  |
| `kanbanState` | enum |  | normal, done, blocked, cancel |
| `lang` | enum |  | en_US |
| `menuId` | ref |  | `website.menu` |
| `note` | html |  |  |
| `organizerId` | ref |  | `res.partner` |
| `publishOn` | datetime |  |  |
| `publishedDate` | datetime |  |  |
| `registerMenu` | boolean |  |  |
| `seatsMax` | integer |  |  |
| `seoName` | text |  |  |
| `stageId` | ref |  | `event.stage` |
| `subtitle` | text |  |  |
| `ticketInstructions` | html |  |  |
| `ownerId` | ref |  | `res.users` |
| `allowedTrackTagIds` | refs |  | `event.track.tag` |
| `communityMenuIds` | list |  | `website.event.menu` |
| `eventMailIds` | list |  | `event.mail` |
| `eventSlotIds` | list |  | `event.slot` |
| `eventTicketIds` | list |  | `event.event.ticket` |
| `generalQuestionIds` | refs |  | `event.question` |
| `introductionMenuIds` | list |  | `website.event.menu` |
| `leadIds` | list |  | `crm.lead` |
| `otherMenuIds` | list |  | `website.event.menu` |
| `questionIds` | refs |  | `event.question` |
| `registerMenuIds` | list |  | `website.event.menu` |
| `registrationIds` | list |  | `event.registration` |
| `saleOrderLinesIds` | list |  | `sale.order.line` |

_Showing 45 of 50 stored fields; the rest are computed or technical._


## `/api/v1/event-tickets`: Event ticket

- ERP: `event.ticket` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned


_ERP model not exposed in the demo user's menus; design from ERPNext below and the app's own needs._


## `/api/v1/event-registrations`: Registration

- ERP: `event.registration` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned

- States (`state`): draft → open → done → cancel

- Actions: `POST /api/v1/event-registrations/{id}/confirm`, `POST /api/v1/event-registrations/{id}/check-in`, `POST /api/v1/event-registrations/{id}/cancel`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `eventId` | ref | yes | `event.event` |
| `active` | boolean |  |  |
| `companyName` | text |  |  |
| `dateClosed` | datetime |  |  |
| `email` | text |  |  |
| `eventSlotId` | ref |  | `event.slot` |
| `eventTicketId` | ref |  | `event.event.ticket` |
| `mainRegistrationId` | ref |  | `event.registration` |
| `name` | text |  |  |
| `contactId` | ref |  | `res.partner` |
| `phone` | text |  |  |
| `posOrderLineId` | ref |  | `pos.order.line` |
| `saleOrderId` | ref |  | `sale.order` |
| `saleOrderLineId` | ref |  | `sale.order.line` |
| `state` | enum |  | draft, open, done, cancel |
| `visitorId` | ref |  | `website.visitor` |
| `registrationAnswerChoiceIds` | list |  | `event.registration.answer` |
| `registrationAnswerIds` | list |  | `event.registration.answer` |
| `saleStatus` (read-only) | enum |  | to_pay, sold, free |

