# API: Documents, knowledge, signatures

Files, wiki, e-signatures, dashboards.

Conventions (paths, filters, paging, errors, actions, webhooks) are in [../12-api-spec.md](../12-api-spec.md). Every resource below lists the **ERP model** and **ERPNext document type** it corresponds to, the **fields** to expose (our camelCase name, type, required, what it points to), the **actions** that change state, and whether **Meloo has the app and the API today**. Field lists come from the live demo and the ERPNext source and are the starting point for each resource's schema; trim and rename in the module's own service, never copy their wording.

## `/api/v1/documents`: Document

- ERP: `documents.document` · ERPNext: `File`
- Meloo today: app partly built; API planned

- Actions: `POST /api/v1/documents/{id}/share`, `POST /api/v1/documents/{id}/lock`, `POST /api/v1/documents/{id}/request`, `POST /api/v1/documents/{id}/move`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `documentToken` | text | yes |  |
| `type` (read-only) | enum | yes | url, binary, folder, request |
| `active` | boolean |  |  |
| `aiSortPrompt` | html |  |  |
| `aiToSort` | boolean |  |  |
| `attachmentId` | ref |  | `ir.attachment` |
| `createActivityDateDeadlineRange` | integer |  |  |
| `createActivityDateDeadlineRangeType` | enum |  | days, weeks, months |
| `createActivityNote` | html |  |  |
| `createActivityOption` | boolean |  |  |
| `createActivitySummary` | text |  |  |
| `createActivityTypeId` | ref |  | `mail.activity.type` |
| `createActivityUserId` | ref |  | `res.users` |
| `fileExtension` | text |  |  |
| `folderId` | ref |  | `documents.document` |
| `handler` | enum |  | spreadsheet, frozen_folder, frozen_spreadsheet |
| `lockUid` | ref |  | `res.users` |
| `name` | text |  |  |
| `ownerId` | ref |  | `res.users` |
| `contactId` | ref |  | `res.partner` |
| `requestActivityId` | ref |  | `mail.activity` |
| `requesteePartnerId` | ref |  | `res.partner` |
| `resId` | many2one_reference |  |  |
| `resModel` | text |  |  |
| `shortcutDocumentId` | ref |  | `documents.document` |
| `thumbnailStatus` | enum |  | present, error, client_generated |
| `url` | text |  |  |
| `accountSettingIds` | list |  | `documents.account.folder.setting` |
| `aiSourcesIds` | list |  | `ai.agent.source` |
| `childrenIds` | list |  | `documents.document` |
| `embeddingIds` | list |  | `ai.embedding` |
| `favoritedIds` | refs |  | `res.users` |
| `previousAttachmentIds` | refs |  | `ir.attachment` |
| `projectIds` | list |  | `project.project` |
| `shortcutIds` | list |  | `documents.document` |
| `spreadsheetImageIds` | refs |  | `ir.attachment` |
| `spreadsheetRevisionIds` | list |  | `spreadsheet.revision` |
| `tagIds` | refs |  | `documents.tag` |
| `embeddingStatus` (read-only) | enum |  | processing, indexed, dirty, failed |
| `fileSize` (read-only) | integer |  |  |
| `shortcutDocumentOwnerId` (read-only) | ref |  | `res.users` |


## `/api/v1/knowledge-articles`: Knowledge article

- ERP: `knowledge.article` · ERPNext: `Wiki Page`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/knowledge-articles/{id}/favourite`, `POST /api/v1/knowledge-articles/{id}/archive`, `POST /api/v1/knowledge-articles/{id}/restore`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `active` | boolean |  |  |
| `body` | html |  |  |
| `coverImageId` | ref |  | `knowledge.cover` |
| `coverImagePosition` | decimal |  |  |
| `fullWidth` | boolean |  |  |
| `icon` | text |  |  |
| `internalPermission` | enum |  | write, read, none |
| `name` | text |  |  |
| `originTemplateId` | ref |  | `knowledge.article` |
| `parentId` | ref |  | `knowledge.article` |
| `publishOn` | datetime |  |  |
| `publishedDate` | datetime |  |  |
| `stageId` | ref |  | `knowledge.article.stage` |
| `templateBody` | html |  |  |
| `templateCategoryId` | ref |  | `knowledge.article.template.category` |
| `templateChildDefaultCreate` | boolean |  |  |
| `templateDescription` | text |  |  |
| `templateName` | text |  |  |
| `templateSequence` | integer |  |  |
| `toDelete` | boolean |  |  |
| `aiSourcesIds` | list |  | `ai.agent.source` |
| `articleMemberIds` | list |  | `knowledge.article.member` |
| `auditReportId` | list |  | `audit.report` |
| `childIds` | list |  | `knowledge.article` |
| `embeddingIds` | list |  | `ai.embedding` |
| `favoriteIds` | list |  | `knowledge.article.favorite` |
| `category` (read-only) | enum |  | workspace, private, shared |
| `embeddingStatus` (read-only) | enum |  | processing, indexed, dirty, failed |
| `inheritedPermission` (read-only) | enum |  | write, read, none |
| `inheritedPermissionParentId` (read-only) | ref |  | `knowledge.article` |
| `lastEditionUid` (read-only) | ref |  | `res.users` |
| `rootArticleId` (read-only) | ref |  | `knowledge.article` |


## `/api/v1/sign-templates`: Signature template

- ERP: `sign.template` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/sign-templates/{id}/send`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `folderId` | ref |  | `documents.document` |
| `message` | html |  |  |
| `modelId` | ref |  | `ir.model` |
| `redirectUrl` | text |  |  |
| `redirectUrlText` | text |  |  |
| `ownerId` | ref |  | `res.users` |
| `authorizedIds` | refs |  | `res.users` |
| `ccPartnerIds` | refs |  | `res.partner` |
| `documentIds` | list |  | `sign.document` |
| `documentsTagIds` | refs |  | `documents.tag` |
| `favoritedIds` | refs |  | `res.users` |
| `groupIds` | refs |  | `res.groups` |
| `tagIds` | refs |  | `sign.template.tag` |

**Nested `lines` (sign.item)**

| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `alignment` | text | yes |  |
| `documentId` | ref | yes | `sign.document` |
| `height` | decimal | yes |  |
| `page` | integer | yes |  |
| `posX` | decimal | yes |  |
| `posY` | decimal | yes |  |
| `typeId` | ref | yes | `sign.item.type` |
| `width` | decimal | yes |  |
| `constant` | boolean |  |  |
| `name` | text |  |  |
| `radioSetId` | ref |  | `sign.item.radio.set` |
| `required` | boolean |  |  |
| `responsibleId` | ref |  | `sign.item.role` |
| `transactionId` | integer |  |  |
| `optionIds` | refs |  | `sign.item.option` |


## `/api/v1/sign-requests`: Signature request

- ERP: `sign.request` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned

- States (`state`): shared → scheduled → sent → signed → canceled → expired

- Actions: `POST /api/v1/sign-requests/{id}/cancel`, `POST /api/v1/sign-requests/{id}/remind`, `POST /api/v1/sign-requests/{id}/download`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `reference` | text | yes |  |
| `sendChannel` | enum | yes | email, shared |
| `templateId` | ref | yes | `sign.template` |
| `active` | boolean |  |  |
| `certificateReference` | boolean |  |  |
| `communicationCompanyId` | ref |  | `res.company` |
| `lastReminder` | date |  |  |
| `message` | html |  |  |
| `referenceDoc` | ref |  | account.account, account.return, account.return.type, account.analytic.account, hr.applicant, appointment.type, knowledge.article.thread, account.asset… |
| `reminder` | integer |  |  |
| `reminderEnabled` | boolean |  |  |
| `scheduledDate` | datetime |  |  |
| `state` | enum |  | shared, scheduled, sent, signed, canceled, expired |
| `subject` | text |  |  |
| `validity` | date |  |  |
| `favoritedIds` | refs |  | `res.users` |
| `requestDocumentIds` | list |  | `sign.request.document` |
| `requestItemIds` | list |  | `sign.request.item` |
| `templateTags` | refs |  | `sign.template.tag` |
| `completionDate` (read-only) | date |  |  |
| `nbClosed` (read-only) | integer |  |  |
| `nbTotal` (read-only) | integer |  |  |
| `nbWait` (read-only) | integer |  |  |

**Nested `lines` (sign.request.item)**

| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `roleId` | ref | yes | `sign.item.role` |
| `latitude` | decimal |  |  |
| `longitude` | decimal |  |  |
| `mailSentOrder` | integer |  |  |
| `contactId` | ref |  | `res.partner` |
| `signerEmail` | text |  |  |
| `smsNumber` | text |  |  |
| `signingDate` | date |  |  |
| `state` | enum |  | sent, completed, canceled |


## `/api/v1/dashboards`: Dashboard

- ERP: `spreadsheet.dashboard` · ERPNext: `Dashboard`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/dashboards/{id}/share`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `dashboardGroupId` | ref | yes | `spreadsheet.dashboard.group` |
| `name` | text | yes |  |
| `sampleDashboardFilePath` | text |  |  |
| `allowedUserIds` | refs |  | `res.users` |
| `favoriteUserIds` | refs |  | `res.users` |
| `groupIds` | refs |  | `res.groups` |
| `mainDataModelIds` | refs |  | `ir.model` |
| `spreadsheetImageIds` | refs |  | `ir.attachment` |
| `spreadsheetRevisionIds` | list |  | `spreadsheet.revision` |

