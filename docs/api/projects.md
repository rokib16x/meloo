# API: Projects, timesheets, planning

Projects, tasks, timesheets, shifts.

Conventions (paths, filters, paging, errors, actions, webhooks) are in [../12-api-spec.md](../12-api-spec.md). Every resource below lists the **ERP model** and **ERPNext document type** it corresponds to, the **fields** to expose (our camelCase name, type, required, what it points to), the **actions** that change state, and whether **Meloo has the app and the API today**. Field lists come from the live demo and the ERPNext source and are the starting point for each resource's schema; trim and rename in the module's own service, never copy their wording.

## `/api/v1/projects`: Project

- ERP: `project.project` · ERPNext: `Project`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/projects/{id}/archive`, `POST /api/v1/projects/{id}/share`, `POST /api/v1/projects/{id}/create-template`, `POST /api/v1/projects/{id}/new-update`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `billingType` | enum | yes | not_billable, manually |
| `lastUpdateStatus` | enum | yes | on_track, at_risk, off_track, on_hold, to_define, done |
| `name` | text | yes |  |
| `privacyVisibility` | enum | yes | followers, invited_users, employees, portal |
| `accountId` | ref |  | `account.analytic.account` |
| `active` | boolean |  |  |
| `allocatedHours` | decimal |  |  |
| `allowBillable` | boolean |  |  |
| `allowMilestones` | boolean |  |  |
| `allowRecurringTasks` | boolean |  |  |
| `allowTaskDependencies` | boolean |  |  |
| `allowTimesheets` | boolean |  |  |
| `date` | date |  |  |
| `dateLastStageUpdate` | datetime |  |  |
| `dateStart` | date |  |  |
| `description` | html |  |  |
| `documentsFolderId` | ref |  | `documents.document` |
| `labelTasks` | text |  |  |
| `lastUpdateId` | ref |  | `project.update` |
| `leadId` | ref |  | `crm.lead` |
| `contactId` | ref |  | `res.partner` |
| `reinvoicedSaleOrderId` | ref |  | `sale.order` |
| `saleLineId` | ref |  | `sale.order.line` |
| `timesheetProductId` | ref |  | `product.product` |
| `ownerId` | ref |  | `res.users` |
| `allowedInternalUserIds` | refs |  | `res.users` |
| `collaboratorIds` | list |  | `project.collaborator` |
| `favoriteUserIds` | refs |  | `res.users` |
| `milestoneIds` | list |  | `project.milestone` |
| `saleLineEmployeeIds` | list |  | `project.sale.line.employee.map` |
| `tagIds` | refs |  | `project.tags` |
| `taskIds` | list |  | `project.task` |
| `tasks` | list |  | `project.task` |
| `timesheetIds` | list |  | `account.analytic.line` |
| `typeIds` | refs |  | `project.task.type` |
| `updateIds` | list |  | `project.update` |

**ERPNext `Project`**: `project_name`* (data), `company`* (link→Company), `naming_series`* (select), `status` (select), `project_type` (link→Project Type), `is_active` (select), `percent_complete_method` (select), `percent_complete` (percent), `project_template` (link→Project Template), `expected_start_date` (date), `expected_end_date` (date), `priority` (select), `department` (link→Department), `customer` (link→Customer), `sales_order` (link→Sales Order), `users` (table→Project User), `notes` (text editor), `actual_start_date` (date), `actual_time` (float), `actual_end_date` (date), `estimated_costing` (currency), `total_costing_amount` (currency), `total_purchase_cost` (currency), `total_sales_amount` (currency), `total_billable_amount` (currency), `total_billed_amount` (currency), `total_consumed_material_cost` (currency), `cost_center` (link→Cost Center) … 14 more
(`*` = required.)


## `/api/v1/tasks`: Task

- ERP: `project.task` · ERPNext: `Task`
- Meloo today: app not built; API planned

- States (`state`): 01_in_progress → 02_changes_requested → 03_approved → 1_done → 1_canceled → 04_waiting_normal

- Actions: `POST /api/v1/tasks/{id}/start-timer`, `POST /api/v1/tasks/{id}/stop-timer`, `POST /api/v1/tasks/{id}/convert`, `POST /api/v1/tasks/{id}/duplicate`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `state` | enum | yes | 01_in_progress, 02_changes_requested, 03_approved, 1_done, 1_canceled, 04_waiting_normal |
| `active` | boolean |  |  |
| `allocatedHours` | decimal |  |  |
| `calendarEventId` | ref |  | `calendar.event` |
| `dateDeadline` | datetime |  |  |
| `dateEnd` | datetime |  |  |
| `description` | html |  |  |
| `displayedImageId` | ref |  | `ir.attachment` |
| `emailFrom` | text |  |  |
| `milestoneId` | ref |  | `project.milestone` |
| `parentId` | ref |  | `project.task` |
| `partnerCompanyName` | text |  |  |
| `contactId` | ref |  | `res.partner` |
| `partnerName` | text |  |  |
| `partnerPhone` | text |  |  |
| `plannedDateBegin` | datetime |  |  |
| `priority` | enum |  | 0, 1, 2, 3 |
| `projectId` | ref |  | `project.project` |
| `recurrenceId` | ref |  | `project.task.recurrence` |
| `recurringTask` | boolean |  |  |
| `saleLineId` | ref |  | `sale.order.line` |
| `stageId` | ref |  | `project.task.type` |
| `childIds` | list |  | `project.task` |
| `dependOnIds` | refs |  | `project.task` |
| `dependentIds` | refs |  | `project.task` |
| `personalStageTypeIds` | refs |  | `project.task.type` |
| `roleIds` | refs |  | `project.role` |
| `tagIds` | refs |  | `project.tags` |
| `timesheetIds` | list |  | `account.analytic.line` |
| `userIds` | refs |  | `res.users` |
| `effectiveHours` (read-only) | decimal |  |  |
| `overtime` (read-only) | decimal |  |  |
| `progress` (read-only) | decimal |  |  |
| `remainingHours` (read-only) | decimal |  |  |
| `saleOrderId` (read-only) | ref |  | `sale.order` |
| `subtaskEffectiveHours` (read-only) | decimal |  |  |
| `totalHoursSpent` (read-only) | decimal |  |  |
| `workingDaysClose` (read-only) | decimal |  |  |
| `workingDaysOpen` (read-only) | decimal |  |  |
| `workingHoursClose` (read-only) | decimal |  |  |
| `workingHoursOpen` (read-only) | decimal |  |  |

**ERPNext `Task`**: `subject`* (data), `project` (link→Project), `issue` (link→Issue), `type` (link→Task Type), `is_group` (check), `status` (select), `priority` (select), `color` (color), `parent_task` (link→Task), `exp_start_date` (datetime), `expected_time` (float), `task_weight` (float), `exp_end_date` (datetime), `progress` (percent), `is_milestone` (check), `description` (text editor), `depends_on` (table→Task Depends On), `act_start_date` (date), `actual_time` (float), `act_end_date` (date), `total_costing_amount` (currency), `total_billing_amount` (currency), `review_date` (date), `closing_date` (date), `department` (link→Department), `company` (link→Company), `completed_by` (link→User), `is_template` (check) … 3 more
(`*` = required.)


## `/api/v1/task-stages`: Task stage

- ERP: `project.task.type` · ERPNext: `Task Type`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `autoValidationState` | boolean |  |  |
| `fold` | boolean |  |  |
| `mailTemplateId` | ref |  | `mail.template` |
| `rottingThresholdDays` | integer |  |  |
| `smsTemplateId` | ref |  | `sms.template` |
| `projectIds` | refs |  | `project.project` |
| `ownerId` (read-only) | ref |  | `res.users` |

**ERPNext `Task Type`**: `weight` (float), `description` (small text)
(`*` = required.)


## `/api/v1/milestones`: Milestone

- ERP: `project.milestone` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/milestones/{id}/reach`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `projectId` | ref | yes | `project.project` |
| `deadline` | date |  |  |
| `quantityPercentage` | decimal |  |  |
| `saleLineId` | ref |  | `sale.order.line` |
| `taskIds` | list |  | `project.task` |
| `reachedDate` (read-only) | date |  |  |


## `/api/v1/project-updates`: Project update

- ERP: `project.update` · ERPNext: `Project Update`
- Meloo today: app not built; API planned

- States (`status`): on_track → at_risk → off_track → on_hold → done


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `projectId` | ref | yes | `project.project` |
| `status` | enum | yes | on_track, at_risk, off_track, on_hold, done |
| `ownerId` | ref | yes | `res.users` |
| `date` | date |  |  |
| `description` | html |  |  |
| `progress` | integer |  |  |
| `allocatedTime` (read-only) | integer |  |  |
| `timesheetTime` (read-only) | integer |  |  |
| `uomId` (read-only) | ref |  | `uom.uom` |

**ERPNext `Project Update`** (submittable: draft → submitted → cancelled): `project`* (link→Project), `sent` (check), `date` (date), `time` (time), `users` (table→Project User), `amended_from` (link→Project Update)
(`*` = required.)


## `/api/v1/project-roles`: Project role

- ERP: `project.role` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `userIds` | refs |  | `res.users` |


## `/api/v1/timesheets`: Timesheet line

- ERP: `account.analytic.line` · ERPNext: `Timesheet`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/timesheets/{id}/validate`, `POST /api/v1/timesheets/{id}/bill`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `amount` | money | yes |  |
| `date` | date | yes |  |
| `accountId` | ref |  | `account.analytic.account` |
| `category` | enum |  | other, invoice, vendor_bill, manufacturing_order, picking_entry, expense |
| `code` | text |  |  |
| `employeeId` | ref |  | `hr.employee` |
| `generalAccountId` | ref |  | `account.account` |
| `globalLeaveId` | ref |  | `resource.calendar.leaves` |
| `holidayId` | ref |  | `hr.leave` |
| `moveLineId` | ref |  | `account.move.line` |
| `name` | text |  |  |
| `orderId` | ref |  | `sale.order` |
| `contactId` | ref |  | `res.partner` |
| `planningSlotId` | ref |  | `planning.slot` |
| `productId` | ref |  | `product.product` |
| `unitId` | ref |  | `uom.uom` |
| `projectId` | ref |  | `project.project` |
| `reference` | text |  |  |
| `soLine` | ref |  | `sale.order.line` |
| `taskId` | ref |  | `project.task` |
| `unitAmount` | decimal |  |  |
| `ownerId` | ref |  | `res.users` |
| `billableType` (read-only) | enum |  | 01_revenues_fixed, 10_service_revenues, 05_revenues_milestones, 07_revenues_manual, 17_subscriptions, 18_expense_revenues, 19_materials, 15_picking_entry_positive… |
| `categoryReport` (read-only) | enum |  | revenues, costs |
| `departmentId` (read-only) | ref |  | `hr.department` |
| `journalId` (read-only) | ref |  | `account.journal` |
| `managerId` (read-only) | ref |  | `hr.employee` |
| `parentTaskId` (read-only) | ref |  | `project.task` |
| `reinvoiceMoveId` (read-only) | ref |  | `account.move` |

**ERPNext `Timesheet`** (submittable: draft → submitted → cancelled): `naming_series`* (select), `time_logs`* (table→Timesheet Detail), `company` (link→Company), `sales_invoice` (link→Sales Invoice), `status` (select), `employee` (link→Employee), `employee_name` (data), `department` (link→Department), `user` (link→User), `start_date` (date), `end_date` (date), `total_hours` (float), `total_billable_hours` (float), `total_billed_hours` (float), `total_costing_amount` (currency), `total_billable_amount` (currency), `total_billed_amount` (currency), `per_billed` (percent), `note` (text editor), `amended_from` (link→Timesheet), `parent_project` (link→Project), `customer` (link→Customer), `currency` (link→Currency), `base_total_costing_amount` (currency), `base_total_billable_amount` (currency), `base_total_billed_amount` (currency), `exchange_rate` (float)
(`*` = required.)


## `/api/v1/planning-slots`: Planning slot

- ERP: `planning.slot` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned

- States (`state`): 1_draft → 2_published → 3_in_progress → 4_completed

- Actions: `POST /api/v1/planning-slots/{id}/publish`, `POST /api/v1/planning-slots/{id}/start`, `POST /api/v1/planning-slots/{id}/complete`, `POST /api/v1/planning-slots/{id}/switch`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `allocatedHours` | decimal |  |  |
| `allocatedPercentage` | decimal |  |  |
| `breakTime` | decimal |  |  |
| `endDatetime` | datetime |  |  |
| `name` | text |  |  |
| `contactId` | ref |  | `res.partner` |
| `partnerPhone` | text |  |  |
| `previousTemplateId` | ref |  | `planning.slot.template` |
| `priority` | enum |  | 0, 1, 2, 3 |
| `projectId` | ref |  | `project.project` |
| `roleId` | ref |  | `planning.role` |
| `saleLineId` | ref |  | `sale.order.line` |
| `startDatetime` | datetime |  |  |
| `state` | enum |  | 1_draft, 2_published, 3_in_progress, 4_completed |
| `taskId` | ref |  | `project.task` |
| `templateId` | ref |  | `planning.slot.template` |
| `templateReset` | boolean |  |  |
| `travelDistanceIn` | decimal |  |  |
| `travelDistanceOut` | decimal |  |  |
| `travelTimeIn` | decimal |  |  |
| `travelTimeOut` | decimal |  |  |
| `travelTimesUpToDate` | boolean |  |  |
| `underWarranty` | boolean |  |  |
| `interventionTimesheetIds` | list |  | `account.analytic.line` |
| `lotIds` | refs |  | `stock.lot` |
| `switchEmployeeIds` | refs |  | `hr.employee` |
| `departmentId` (read-only) | ref |  | `hr.department` |
| `effectiveHours` (read-only) | decimal |  |  |
| `helpdeskTicketId` (read-only) | ref |  | `helpdesk.ticket` |
| `managerId` (read-only) | ref |  | `hr.employee` |
| `percentageHours` (read-only) | decimal |  |  |
| `recurrencyId` (read-only) | ref |  | `planning.recurrency` |
| `saleOrderId` (read-only) | ref |  | `sale.order` |


## `/api/v1/planning-roles`: Planning role

- ERP: `planning.role` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `syncShiftRental` | boolean |  |  |
| `posConfigIds` | refs |  | `pos.config` |
| `productIds` | list |  | `product.template` |


## `/api/v1/shift-templates`: Shift template

- ERP: `planning.slot.template` · ERPNext: `Shift Type`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `active` | boolean |  |  |
| `durationDays` | integer |  |  |
| `endTime` | decimal |  |  |
| `projectId` | ref |  | `project.project` |
| `roleId` | ref |  | `planning.role` |
| `startTime` | decimal |  |  |
| `taskId` | ref |  | `project.task` |
| `name` (read-only) | text |  |  |

