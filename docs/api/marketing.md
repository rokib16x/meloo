# API: Email marketing

Mailings, lists, contacts.

Conventions (paths, filters, paging, errors, actions, webhooks) are in [../12-api-spec.md](../12-api-spec.md). Every resource below lists the **ERP model** and **ERPNext document type** it corresponds to, the **fields** to expose (our camelCase name, type, required, what it points to), the **actions** that change state, and whether **Meloo has the app and the API today**. Field lists come from the live demo and the ERPNext source and are the starting point for each resource's schema; trim and rename in the module's own service, never copy their wording.

## `/api/v1/mailings`: Mailing

- ERP: `mailing.mailing` · ERPNext: `Email Campaign`, `Newsletter`
- Meloo today: app not built; API planned

- States (`state`): draft → in_queue → sending → done

- Actions: `POST /api/v1/mailings/{id}/send`, `POST /api/v1/mailings/{id}/schedule`, `POST /api/v1/mailings/{id}/cancel`, `POST /api/v1/mailings/{id}/duplicate`, `POST /api/v1/mailings/{id}/test`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `mailingModelId` | ref | yes | `ir.model` |
| `mailingType` | enum | yes | mail |
| `scheduleType` | enum | yes | now, scheduled |
| `state` | enum | yes | draft, in_queue, sending, done |
| `subject` | text | yes |  |
| `abTestingEnabled` | boolean |  |  |
| `abTestingPc` | integer |  |  |
| `abTestingVersionName` | text |  |  |
| `active` | boolean |  |  |
| `bodyArch` | html |  |  |
| `bodyHtml` | html |  |  |
| `emailFrom` | text |  |  |
| `keepArchives` | boolean |  |  |
| `lang` | text |  |  |
| `mailServerId` | ref |  | `ir.mail_server` |
| `mailingDomain` | text |  |  |
| `replyTo` | text |  |  |
| `replyToMode` | enum |  | update, new |
| `scheduleDate` | datetime |  |  |
| `sentDate` | datetime |  |  |
| `ownerId` | ref |  | `res.users` |
| `attachmentIds` | refs |  | `ir.attachment` |
| `contactListIds` | refs |  | `mailing.list` |
| `mailingFilterIds` | refs |  | `mailing.filter` |
| `mailingTraceIds` | list |  | `mailing.trace` |

**ERPNext `Email Campaign`**: `campaign_name`* (link→Campaign), `start_date`* (date), `email_campaign_for`* (select), `recipient`* (dynamic link), `status` (select), `end_date` (date), `sender` (link→User)
(`*` = required.)


## `/api/v1/mailing-lists`: Mailing list

- ERP: `mailing.list` · ERPNext: `Email Group`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `contactIds` | refs |  | `mailing.contact` |
| `mailingIds` | refs |  | `mailing.mailing` |
| `subscriptionIds` | list |  | `mailing.subscription` |


## `/api/v1/mailing-contacts`: Mailing contact

- ERP: `mailing.contact` · ERPNext: `Email Group Member`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/mailing-contacts/{id}/unsubscribe`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `companyName` | text |  |  |
| `countryId` | ref |  | `res.country` |
| `email` | text |  |  |
| `firstName` | text |  |  |
| `lastClickedDatetime` | datetime |  |  |
| `lastName` | text |  |  |
| `lastOpenedDatetime` | datetime |  |  |
| `lastRepliedDatetime` | datetime |  |  |
| `name` | text |  |  |
| `contactId` | ref |  | `res.partner` |
| `listIds` | refs |  | `mailing.list` |
| `subscriptionIds` | list |  | `mailing.subscription` |
| `tagIds` | refs |  | `res.partner.category` |


## `/api/v1/blocked-emails`: Blocked email

- ERP: `mail.blacklist` · ERPNext: `Email Domain Blocklist`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `email` | text | yes |  |
| `active` | boolean |  |  |
| `optOutReasonId` | ref |  | `mailing.subscription.optout` |

