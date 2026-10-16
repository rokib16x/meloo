# API: Platform

Users, companies, files, notes, activities, automation, templates, tokens, webhooks.

Conventions (paths, filters, paging, errors, actions, webhooks) are in [../12-api-spec.md](../12-api-spec.md). Every resource below lists the **ERP model** and **ERPNext document type** it corresponds to, the **fields** to expose (our camelCase name, type, required, what it points to), the **actions** that change state, and whether **Meloo has the app and the API today**. Field lists come from the live demo and the ERPNext source and are the starting point for each resource's schema; trim and rename in the module's own service, never copy their wording.

## `/api/v1/users`: User

- ERP: `res.users` · ERPNext: `User`
- Meloo today: app built; API planned

- Actions: `POST /api/v1/users/{id}/invite`, `POST /api/v1/users/{id}/deactivate`, `POST /api/v1/users/{id}/reset-password`, `POST /api/v1/users/{id}/set-roles`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `login` | text | yes |  |
| `notificationType` | enum | yes | email, inbox |
| `contactId` | ref | yes | `res.partner` |
| `actionId` | ref |  | `ir.actions.actions` |
| `active` | boolean |  |  |
| `helpdeskTargetClosed` | integer |  |  |
| `helpdeskTargetSuccess` | decimal |  |  |
| `manualImStatus` | enum |  | away, busy, offline |
| `outOfOfficeFrom` | datetime |  |  |
| `outOfOfficeMessage` | html |  |  |
| `outOfOfficeTo` | datetime |  |  |
| `propertyWarehouseId` | ref |  | `stock.warehouse` |
| `tourEnabled` | boolean |  |  |
| `allEmployeeIds` | list |  | `hr.employee` |
| `apiKeyIds` | list |  | `res.users.apikeys` |
| `appointmentTypeIds` | refs |  | `appointment.type` |
| `authPasskeyKeyIds` | list |  | `auth.passkey.key` |
| `calendarUserIds` | list |  | `calendar.user` |
| `crmTeamMemberIds` | list |  | `crm.team.member` |
| `deviceIds` | list |  | `res.device` |
| `digestIds` | refs |  | `digest.digest` |
| `employeeIds` | list |  | `hr.employee` |
| `favoriteProjectIds` | refs |  | `project.project` |
| `groupIds` | refs |  | `res.groups` |
| `logIds` | list |  | `res.users.log` |
| `presenceIds` | list |  | `mail.presence` |
| `projectRoleIds` | refs |  | `project.role` |
| `resUsersSettingsIds` | list |  | `res.users.settings` |
| `roleIds` | refs |  | `res.role` |
| `sessionIds` | list |  | `res.session` |
| `taskIds` | refs |  | `project.task` |
| `totpTrustedDeviceIds` | list |  | `auth_totp.device` |
| `vehicleWarehouseIds` | refs |  | `planning.vehicle.warehouse` |
| `primaryCalendarId` (read-only) | ref |  | `calendar.calendar` |
| `saleTeamId` (read-only) | ref |  | `crm.team` |


## `/api/v1/companies`: Company

- ERP: `res.company` · ERPNext: `Company`
- Meloo today: app partly built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `accountPriceInclude` | enum | yes | tax_included, tax_excluded |
| `accountReturnPeriodicity` | enum | yes | monthly, 2_months, trimester, 4_months, semester, year, fiscalyear |
| `accountReturnReminderDay` | integer | yes |  |
| `currencyIntervalUnit` | enum | yes | manually, daily, weekly, monthly |
| `deferredExpenseAmountComputationMethod` | enum | yes | day, month, full_months |
| `deferredExpensePeriodicity` | enum | yes | month, year |
| `deferredRevenueAmountComputationMethod` | enum | yes | day, month, full_months |
| `deferredRevenuePeriodicity` | enum | yes | month, year |
| `documentsEmployeeFolderId` | ref | yes | `documents.document` |
| `fieldServiceTravelFeesMode` | enum | yes | fixed, distance |
| `fiscalyearLastDay` | integer | yes |  |
| `fiscalyearLastMonth` | enum | yes | 1, 2, 3, 4, 5, 6, 7, 8… |
| `generateDeferredExpenseEntriesMethod` | enum | yes | on_validation, manual |
| `generateDeferredRevenueEntriesMethod` | enum | yes | on_validation, manual |
| `horizonDays` | integer | yes |  |
| `inventoryPeriod` | enum | yes | manual, daily, monthly |
| `name` | text | yes |  |
| `contactId` | ref | yes | `res.partner` |
| `pickingPolicy` | enum | yes | direct, one |
| `planningEmployeeUnavailabilities` | enum | yes | switch, unassign |
| `planningGenerationInterval` | integer | yes |  |
| `saleInvoicePolicy` | enum | yes | order, delivery |
| `securityLead` | integer | yes |  |
| `timesheetMailEmployeeInterval` | enum | yes | weeks, months |
| `timesheetMailInterval` | enum | yes | weeks, months |
| `accountCashBasisBaseAccountId` | ref |  | `account.account` |
| `accountCheckPrintingDateLabel` | boolean |  |  |
| `accountCheckPrintingLayout` | enum |  | disabled, l10n_us_check_printing.action_print_check_top, l10n_us_check_printing.action_print_check_middle, l10n_us_check_printing.action_print_check_bottom, l10n_us_check_printing.action_print_blank_check_top, l10n_us_check_printing.action_print_blank_check_middle, l10n_us_check_printing.action_print_blank_check_bottom |
| `accountCheckPrintingMarginLeft` | decimal |  |  |
| `accountCheckPrintingMarginRight` | decimal |  |  |
| `accountCheckPrintingMarginTop` | decimal |  |  |
| `accountCheckPrintingMultiStub` | boolean |  |  |
| `accountDefaultPosReceivableAccountId` | ref |  | `account.account` |
| `accountDiscountExpenseAllocationId` | ref |  | `account.account` |
| `accountDiscountIncomeAllocationId` | ref |  | `account.account` |
| `accountFiscalCountryId` | ref |  | `res.country` |
| `accountFolderId` | ref |  | `documents.document` |
| `accountJournalEarlyPayDiscountGainAccountId` | ref |  | `account.account` |
| `accountJournalEarlyPayDiscountLossAccountId` | ref |  | `account.account` |
| `accountJournalSuspenseAccountId` | ref |  | `account.account` |
| `accountOpeningDate` | date |  |  |
| `accountOpeningMoveId` | ref |  | `account.move` |
| `accountProductionWipAccountId` | ref |  | `account.account` |
| `accountProductionWipOverheadAccountId` | ref |  | `account.account` |
| `accountPurchaseReceiptFiscalPositionId` | ref |  | `account.fiscal.position` |

_Showing 45 of 216 stored fields; the rest are computed or technical._

**ERPNext `Company`**: `company_name`* (data), `abbr`* (data), `default_currency`* (link→Currency), `country`* (link→Country), `valuation_method`* (select), `is_group` (check), `default_finance_book` (link→Finance Book), `domain` (data), `parent_company` (link→Company), `company_description` (text editor), `monthly_sales_target` (currency), `total_monthly_sales` (currency), `default_letter_head` (link→Letter Head), `default_holiday_list` (link→Holiday List), `default_warehouse_for_sales_return` (link→Warehouse), `create_chart_of_accounts_based_on` (select), `chart_of_accounts` (select), `existing_company` (link→Company), `tax_id` (data), `date_of_establishment` (date), `default_bank_account` (link→Account), `default_cash_account` (link→Account), `default_receivable_account` (link→Account), `round_off_account` (link→Account), `round_off_cost_center` (link→Cost Center), `write_off_account` (link→Account), `bank_charges_account` (link→Account), `exchange_gain_loss_account` (link→Account) … 68 more
(`*` = required.)


## `/api/v1/outlets`: Outlet / branch

- ERP: `res.company` · ERPNext: `Branch`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `accountPriceInclude` | enum | yes | tax_included, tax_excluded |
| `accountReturnPeriodicity` | enum | yes | monthly, 2_months, trimester, 4_months, semester, year, fiscalyear |
| `accountReturnReminderDay` | integer | yes |  |
| `currencyIntervalUnit` | enum | yes | manually, daily, weekly, monthly |
| `deferredExpenseAmountComputationMethod` | enum | yes | day, month, full_months |
| `deferredExpensePeriodicity` | enum | yes | month, year |
| `deferredRevenueAmountComputationMethod` | enum | yes | day, month, full_months |
| `deferredRevenuePeriodicity` | enum | yes | month, year |
| `documentsEmployeeFolderId` | ref | yes | `documents.document` |
| `fieldServiceTravelFeesMode` | enum | yes | fixed, distance |
| `fiscalyearLastDay` | integer | yes |  |
| `fiscalyearLastMonth` | enum | yes | 1, 2, 3, 4, 5, 6, 7, 8… |
| `generateDeferredExpenseEntriesMethod` | enum | yes | on_validation, manual |
| `generateDeferredRevenueEntriesMethod` | enum | yes | on_validation, manual |
| `horizonDays` | integer | yes |  |
| `inventoryPeriod` | enum | yes | manual, daily, monthly |
| `name` | text | yes |  |
| `contactId` | ref | yes | `res.partner` |
| `pickingPolicy` | enum | yes | direct, one |
| `planningEmployeeUnavailabilities` | enum | yes | switch, unassign |
| `planningGenerationInterval` | integer | yes |  |
| `saleInvoicePolicy` | enum | yes | order, delivery |
| `securityLead` | integer | yes |  |
| `timesheetMailEmployeeInterval` | enum | yes | weeks, months |
| `timesheetMailInterval` | enum | yes | weeks, months |
| `accountCashBasisBaseAccountId` | ref |  | `account.account` |
| `accountCheckPrintingDateLabel` | boolean |  |  |
| `accountCheckPrintingLayout` | enum |  | disabled, l10n_us_check_printing.action_print_check_top, l10n_us_check_printing.action_print_check_middle, l10n_us_check_printing.action_print_check_bottom, l10n_us_check_printing.action_print_blank_check_top, l10n_us_check_printing.action_print_blank_check_middle, l10n_us_check_printing.action_print_blank_check_bottom |
| `accountCheckPrintingMarginLeft` | decimal |  |  |
| `accountCheckPrintingMarginRight` | decimal |  |  |
| `accountCheckPrintingMarginTop` | decimal |  |  |
| `accountCheckPrintingMultiStub` | boolean |  |  |
| `accountDefaultPosReceivableAccountId` | ref |  | `account.account` |
| `accountDiscountExpenseAllocationId` | ref |  | `account.account` |
| `accountDiscountIncomeAllocationId` | ref |  | `account.account` |
| `accountFiscalCountryId` | ref |  | `res.country` |
| `accountFolderId` | ref |  | `documents.document` |
| `accountJournalEarlyPayDiscountGainAccountId` | ref |  | `account.account` |
| `accountJournalEarlyPayDiscountLossAccountId` | ref |  | `account.account` |
| `accountJournalSuspenseAccountId` | ref |  | `account.account` |
| `accountOpeningDate` | date |  |  |
| `accountOpeningMoveId` | ref |  | `account.move` |
| `accountProductionWipAccountId` | ref |  | `account.account` |
| `accountProductionWipOverheadAccountId` | ref |  | `account.account` |
| `accountPurchaseReceiptFiscalPositionId` | ref |  | `account.fiscal.position` |

_Showing 45 of 216 stored fields; the rest are computed or technical._

**ERPNext `Branch`**: `branch`* (data)
(`*` = required.)


## `/api/v1/currencies`: Currency

- ERP: `res.currency` · ERPNext: `Currency`
- Meloo today: app built; API planned

- Actions: `POST /api/v1/currencies/{id}/activate`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `symbol` | text | yes |  |
| `active` | boolean |  |  |
| `currencySubunitLabel` | text |  |  |
| `currencyUnitLabel` | text |  |  |
| `fullName` | text |  |  |
| `isoNumeric` | integer |  |  |
| `position` | enum |  | after, before |
| `rounding` | decimal |  |  |
| `rateIds` | list |  | `res.currency.rate` |
| `decimalPlaces` (read-only) | integer |  |  |


## `/api/v1/currency-rates`: Currency rate

- ERP: `res.currency.rate` · ERPNext: `Currency Exchange`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | date | yes |  |
| `rate` | decimal |  |  |

**ERPNext `Currency Exchange`**: `date`* (date), `from_currency`* (link→Currency), `to_currency`* (link→Currency), `exchange_rate`* (float), `for_buying` (check), `for_selling` (check)
(`*` = required.)


## `/api/v1/languages`: Language

- ERP: `res.lang` · ERPNext: `Language`
- Meloo today: app partly built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `code` | text | yes |  |
| `dateFormat` | enum | yes | %d/%m/%Y, %m/%d/%Y, %Y/%m/%d, %d-%m-%Y, %m-%d-%Y, %Y-%m-%d, %d.%m.%Y, %m.%d.%Y… |
| `decimalPoint` | text | yes |  |
| `direction` | enum | yes | ltr, rtl |
| `grouping` | enum | yes | [3,0], [3,2,0] |
| `name` | text | yes |  |
| `timeFormat` | enum | yes | %H:%M:%S, %I:%M:%S %p |
| `urlCode` | text | yes |  |
| `weekStart` | enum | yes | 1, 2, 3, 4, 5, 6, 7 |
| `active` | boolean |  |  |
| `isoCode` | text |  |  |
| `thousandsSep` | text |  |  |


## `/api/v1/countries`: Country

- ERP: `res.country` · ERPNext: `Country`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `code` | text | yes |  |
| `name` | text | yes |  |
| `zipApplicability` | enum | yes | required, optional, not_applicable |
| `addressFormat` | text |  |  |
| `addressViewId` | ref |  | `ir.ui.view` |
| `enforceCities` | boolean |  |  |
| `namePosition` | enum |  | before, after |
| `phoneCode` | integer |  |  |
| `stateRequired` | boolean |  |  |
| `vatLabel` | text |  |  |
| `countryGroupIds` | refs |  | `res.country.group` |
| `stateIds` | list |  | `res.country.state` |


## `/api/v1/sequences`: Number sequence

- ERP: `ir.sequence` · ERPNext: `Naming Series`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `implementation` | enum | yes | standard, no_gap |
| `name` | text | yes |  |
| `numberIncrement` | integer | yes |  |
| `numberNext` | integer | yes |  |
| `padding` | integer | yes |  |
| `active` | boolean |  |  |
| `code` | text |  |  |
| `prefix` | text |  |  |
| `suffix` | text |  |  |
| `dateRangeIds` | list |  | `ir.sequence.date_range` |


## `/api/v1/attachments`: File attachment

- ERP: `ir.attachment` · ERPNext: `File`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `type` | enum | yes | url, binary |
| `description` | text |  |  |
| `key` | text |  |  |
| `originalId` | ref |  | `ir.attachment` |
| `public` | boolean |  |  |
| `resField` | text |  |  |
| `resId` | many2one_reference |  |  |
| `resModel` | text |  |  |
| `storeFname` | text |  |  |
| `themeTemplateId` | ref |  | `theme.ir.attachment` |
| `url` | text |  |  |
| `aiSourcesIds` | list |  | `ai.agent.source` |
| `documentIds` | list |  | `documents.document` |
| `embeddingIds` | list |  | `ai.embedding` |
| `voiceIds` | list |  | `discuss.voice.metadata` |
| `embeddingStatus` (read-only) | enum |  | processing, indexed, dirty, failed |
| `fileSize` (read-only) | integer |  |  |


## `/api/v1/notes`: Note on a record

- ERP: `mail.message` · ERPNext: `Comment`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `authorGuestId` | ref |  | `mail.guest` |
| `authorId` | ref |  | `res.partner` |
| `body` | html |  |  |
| `date` | datetime |  |  |
| `emailFrom` | text |  |  |
| `emailLayoutXmlid` | text |  |  |
| `incomingEmailCc` | text |  |  |
| `incomingEmailTo` | text |  |  |
| `mailActivityTypeId` | ref |  | `mail.activity.type` |
| `mailServerId` | ref |  | `ir.mail_server` |
| `model` | text |  |  |
| `outgoingEmailTo` | text |  |  |
| `parentId` | ref |  | `mail.message` |
| `pinnedAt` | datetime |  |  |
| `recordCompanyId` | ref |  | `res.company` |
| `replyTo` | text |  |  |
| `replyToForceNew` | boolean |  |  |
| `resId` | many2one_reference |  |  |
| `subject` | text |  |  |
| `subtypeId` | ref |  | `mail.message.subtype` |
| `attachmentIds` | refs |  | `ir.attachment` |
| `bookmarkedPartnerIds` | refs |  | `res.partner` |
| `callHistoryIds` | list |  | `discuss.call.history` |
| `childIds` | list |  | `mail.message` |
| `endedPollIds` | list |  | `mail.poll` |
| `mailIds` | list |  | `mail.mail` |
| `notificationIds` | list |  | `mail.notification` |
| `notifiedPartnerIds` | refs |  | `res.partner` |
| `partnerCcIds` | refs |  | `res.partner` |
| `partnerIds` | refs |  | `res.partner` |
| `reactionIds` | list |  | `mail.message.reaction` |
| `startedPollIds` | list |  | `mail.poll` |


## `/api/v1/activities`: Scheduled activity

- ERP: `mail.activity` · ERPNext: `ToDo`
- Meloo today: app built; API planned

- Actions: `POST /api/v1/activities/{id}/done`, `POST /api/v1/activities/{id}/reschedule`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `dateDeadline` | date | yes |  |
| `active` | boolean |  |  |
| `calendarEventId` | ref |  | `calendar.event` |
| `feedback` | text |  |  |
| `note` | html |  |  |
| `phone` | text |  |  |
| `resId` | many2one_reference |  |  |
| `resModelId` | ref |  | `ir.model` |
| `roleId` | ref |  | `res.role` |
| `studioApprovalRequestId` | ref |  | `studio.approval.request` |
| `summary` | text |  |  |
| `ownerId` | ref |  | `res.users` |
| `attachmentIds` | refs |  | `ir.attachment` |
| `requestedDocumentIds` | list |  | `documents.document` |
| `dateDone` (read-only) | date |  |  |
| `resName` (read-only) | text |  |  |
| `technicalUsage` (read-only) | enum |  | none, hr_expiring_contract, hr_expiring_work_permit |
| `userTz` (read-only) | enum |  | Africa/Abidjan, Africa/Accra, Africa/Addis_Ababa, Africa/Algiers, Africa/Asmara, Africa/Asmera, Africa/Bamako, Africa/Bangui… |


## `/api/v1/activity-types`: Activity type

- ERP: `mail.activity.type` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `delayFrom` | enum | yes | current_date, previous_activity |
| `delayUnit` | enum | yes | days, weeks, months |
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `category` | enum |  | default, upload_file, phonecall, meeting, sign_request |
| `decorationType` | enum |  | warning, danger |
| `defaultNote` | html |  |  |
| `defaultRoleId` | ref |  | `res.role` |
| `defaultUserId` | ref |  | `res.users` |
| `folderId` | ref |  | `documents.document` |
| `icon` | text |  |  |
| `resModel` | enum |  | account.account, account.return, account.return.type, account.analytic.account, hr.applicant, appointment.type, knowledge.article.thread, account.asset… |
| `suggestedNextTypeId` | ref |  | `mail.activity.type` |
| `summary` | text |  |  |
| `mailTemplateIds` | refs |  | `mail.template` |
| `previousTypeIds` | refs |  | `mail.activity.type` |
| `tagIds` | refs |  | `documents.tag` |


## `/api/v1/activity-plans`: Activity plan

- ERP: `mail.activity.plan` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/activity-plans/{id}/launch`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `resModel` | enum | yes | account.account, account.return, hr.applicant, appointment.type, account.asset, base.automation, res.partner.bank, account.online.link… |
| `resModelId` | ref | yes | `ir.model` |
| `active` | boolean |  |  |
| `departmentId` | ref |  | `hr.department` |
| `templateIds` | list |  | `mail.activity.plan.template` |


## `/api/v1/mail-templates`: Email template

- ERP: `mail.template` · ERPNext: `Email Template`
- Meloo today: app built; API planned

- Actions: `POST /api/v1/mail-templates/{id}/preview`, `POST /api/v1/mail-templates/{id}/send-test`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `active` | boolean |  |  |
| `autoDelete` | boolean |  |  |
| `bodyHtml` | html |  |  |
| `description` | text |  |  |
| `emailCc` | text |  |  |
| `emailFrom` | text |  |  |
| `emailLayoutForceFooter` | boolean |  |  |
| `emailLayoutForceHeader` | boolean |  |  |
| `emailLayoutXmlid` | text |  |  |
| `emailTo` | text |  |  |
| `lang` | text |  |  |
| `mailServerId` | ref |  | `ir.mail_server` |
| `modelId` | ref |  | `ir.model` |
| `name` | text |  |  |
| `partnerCc` | text |  |  |
| `partnerTo` | text |  |  |
| `replyTo` | text |  |  |
| `scheduledDate` | text |  |  |
| `subject` | text |  |  |
| `templateFs` | text |  |  |
| `ownerId` | ref |  | `res.users` |
| `attachmentIds` | refs |  | `ir.attachment` |
| `reportTemplateIds` | refs |  | `ir.actions.report` |
| `refIrActWindow` (read-only) | ref |  | `ir.actions.act_window` |


## `/api/v1/automation-rules`: Automation rule

- ERP: `base.automation` · ERPNext: `Auto Repeat`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/automation-rules/{id}/run-now`, `POST /api/v1/automation-rules/{id}/enable`, `POST /api/v1/automation-rules/{id}/disable`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `modelId` | ref | yes | `ir.model` |
| `name` | text | yes |  |
| `trigger` | enum | yes | on_stage_set, on_user_set, on_tag_set, on_state_set, on_priority_set, on_archive, on_unarchive, on_create… |
| `active` | boolean |  |  |
| `aiAutosortFolderId` | ref |  | `documents.document` |
| `description` | html |  |  |
| `filterDomain` | text |  |  |
| `filterPreDomain` | text |  |  |
| `logWebhookCalls` | boolean |  |  |
| `recordGetter` | text |  |  |
| `trgDateCalendarId` | ref |  | `resource.calendar` |
| `trgDateId` | ref |  | `ir.model.fields` |
| `trgDateRange` | integer |  |  |
| `trgDateRangeMode` | enum |  | after, before |
| `trgDateRangeType` | enum |  | minutes, hour, day, month |
| `trgDateResourceFieldId` | ref |  | `ir.model.fields` |
| `trgFieldRef` | many2one_reference |  |  |
| `trgSelectionFieldId` | ref |  | `ir.model.fields.selection` |
| `actionServerIds` | list |  | `ir.actions.server` |
| `onChangeFieldIds` | refs |  | `ir.model.fields` |
| `triggerFieldIds` | refs |  | `ir.model.fields` |


## `/api/v1/scheduled-actions`: Scheduled action

- ERP: `ir.cron` · ERPNext: `Scheduled Job Type`
- Meloo today: app partly built; API planned

- Actions: `POST /api/v1/scheduled-actions/{id}/run-now`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `intervalNumber` | integer | yes |  |
| `intervalType` | enum | yes | minutes, hours, days, weeks, months |
| `irActionsServerId` | ref | yes | `ir.actions.server` |
| `nextcall` | datetime | yes |  |
| `ownerId` | ref | yes | `res.users` |
| `active` | boolean |  |  |
| `firstFailureDate` | datetime |  |  |
| `lastcall` | datetime |  |  |
| `priority` | integer |  |  |
| `cronName` (read-only) | text |  |  |


## `/api/v1/saved-filters`: Saved filter (favourite)

- ERP: `ir.filters` · ERPNext: `List View Settings`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `context` | text | yes |  |
| `domain` | text | yes |  |
| `modelId` | enum | yes | auth_totp.wizard, account.edi.xml.ubl_a_nz, ai.agent, ai.agent.source, ai.embedding.mixin, ai.attachment.vacuum, ai.session, ai.session.event… |
| `name` | text | yes |  |
| `sort` | text | yes |  |
| `actionId` | ref |  | `ir.actions.actions` |
| `active` | boolean |  |  |
| `embeddedActionId` | ref |  | `ir.embedded.actions` |
| `embeddedParentResId` | integer |  |  |
| `userIds` | refs |  | `res.users` |


## `/api/v1/exports`: Export template

- ERP: `ir.exports` · ERPNext: `Data Export`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text |  |  |
| `resource` | text |  |  |
| `exportFields` | list |  | `ir.exports.line` |
| `exportLanguageIds` | refs |  | `res.lang` |


## `/api/v1/api-tokens`: API token

- ERP: `res.users` · ERPNext: `API Key`
- Meloo today: app built; API planned

- Actions: `POST /api/v1/api-tokens/{id}/revoke`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `login` | text | yes |  |
| `notificationType` | enum | yes | email, inbox |
| `contactId` | ref | yes | `res.partner` |
| `actionId` | ref |  | `ir.actions.actions` |
| `active` | boolean |  |  |
| `helpdeskTargetClosed` | integer |  |  |
| `helpdeskTargetSuccess` | decimal |  |  |
| `manualImStatus` | enum |  | away, busy, offline |
| `outOfOfficeFrom` | datetime |  |  |
| `outOfOfficeMessage` | html |  |  |
| `outOfOfficeTo` | datetime |  |  |
| `propertyWarehouseId` | ref |  | `stock.warehouse` |
| `tourEnabled` | boolean |  |  |
| `allEmployeeIds` | list |  | `hr.employee` |
| `apiKeyIds` | list |  | `res.users.apikeys` |
| `appointmentTypeIds` | refs |  | `appointment.type` |
| `authPasskeyKeyIds` | list |  | `auth.passkey.key` |
| `calendarUserIds` | list |  | `calendar.user` |
| `crmTeamMemberIds` | list |  | `crm.team.member` |
| `deviceIds` | list |  | `res.device` |
| `digestIds` | refs |  | `digest.digest` |
| `employeeIds` | list |  | `hr.employee` |
| `favoriteProjectIds` | refs |  | `project.project` |
| `groupIds` | refs |  | `res.groups` |
| `logIds` | list |  | `res.users.log` |
| `presenceIds` | list |  | `mail.presence` |
| `projectRoleIds` | refs |  | `project.role` |
| `resUsersSettingsIds` | list |  | `res.users.settings` |
| `roleIds` | refs |  | `res.role` |
| `sessionIds` | list |  | `res.session` |
| `taskIds` | refs |  | `project.task` |
| `totpTrustedDeviceIds` | list |  | `auth_totp.device` |
| `vehicleWarehouseIds` | refs |  | `planning.vehicle.warehouse` |
| `primaryCalendarId` (read-only) | ref |  | `calendar.calendar` |
| `saleTeamId` (read-only) | ref |  | `crm.team` |


## `/api/v1/webhooks`: Webhook

- ERP: `base.automation` · ERPNext: `Webhook`
- Meloo today: app built; API planned

- Actions: `POST /api/v1/webhooks/{id}/test`, `POST /api/v1/webhooks/{id}/redeliver`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `modelId` | ref | yes | `ir.model` |
| `name` | text | yes |  |
| `trigger` | enum | yes | on_stage_set, on_user_set, on_tag_set, on_state_set, on_priority_set, on_archive, on_unarchive, on_create… |
| `active` | boolean |  |  |
| `aiAutosortFolderId` | ref |  | `documents.document` |
| `description` | html |  |  |
| `filterDomain` | text |  |  |
| `filterPreDomain` | text |  |  |
| `logWebhookCalls` | boolean |  |  |
| `recordGetter` | text |  |  |
| `trgDateCalendarId` | ref |  | `resource.calendar` |
| `trgDateId` | ref |  | `ir.model.fields` |
| `trgDateRange` | integer |  |  |
| `trgDateRangeMode` | enum |  | after, before |
| `trgDateRangeType` | enum |  | minutes, hour, day, month |
| `trgDateResourceFieldId` | ref |  | `ir.model.fields` |
| `trgFieldRef` | many2one_reference |  |  |
| `trgSelectionFieldId` | ref |  | `ir.model.fields.selection` |
| `actionServerIds` | list |  | `ir.actions.server` |
| `onChangeFieldIds` | refs |  | `ir.model.fields` |
| `triggerFieldIds` | refs |  | `ir.model.fields` |


## `/api/v1/custom-fields`: Custom field

- ERP: `ir.model` · ERPNext: `Custom Field`
- Meloo today: app built; API planned


_ERP model not exposed in the demo user's menus; design from ERPNext below and the app's own needs._


## `/api/v1/roles`: Role

- ERP: `res.groups` · ERPNext: `Role`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `apiKeyDuration` | decimal |  |  |
| `comment` | text |  |  |
| `privilegeId` | ref |  | `res.groups.privilege` |
| `share` | boolean |  |  |
| `impliedByIds` | refs |  | `res.groups` |
| `impliedIds` | refs |  | `res.groups` |
| `menuAccess` | refs |  | `ir.ui.menu` |
| `userIds` | refs |  | `res.users` |
| `viewAccess` | refs |  | `ir.ui.view` |


## `/api/v1/companies-bank-accounts`: Company bank account

- ERP: `res.partner.bank` · ERPNext: `Bank Account`
- Meloo today: app partly built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `accountNumber` | text | yes |  |
| `clearingLabelId` | ref | yes | `clearing.label` |
| `l10nUsBankAccountType` | enum | yes | checking, savings |
| `contactId` | ref | yes | `res.partner` |
| `active` | boolean |  |  |
| `allowOutPayment` | boolean |  |  |
| `bankBic` | text |  |  |
| `bankName` | text |  |  |
| `city` | text |  |  |
| `clearingNumber` | text |  |  |
| `countryId` | ref |  | `res.country` |
| `holderName` | text |  |  |
| `intermediaryBankBic` | text |  |  |
| `note` | text |  |  |
| `stageOrStateId` | ref |  | `res.country.state` |
| `street` | text |  |  |
| `street2` | text |  |  |
| `zip` | text |  |  |
| `relatedMoves` | list |  | `account.move` |
| `sanitizedAccountNumber` (read-only) | text |  |  |

**ERPNext `Bank Account`**: `account_name`* (data), `bank`* (link→Bank), `account` (link→Account), `account_type` (link→Bank Account Type), `account_subtype` (link→Bank Account Subtype), `is_default` (check), `is_company_account` (check), `company` (link→Company), `party_type` (link→DocType), `party` (dynamic link), `iban` (data), `bank_account_no` (data), `statement_password` (password), `last_integration_date` (date), `mask` (data), `branch_code` (data), `disabled` (check), `is_credit_card` (check)
(`*` = required.)

