# API: People

Employees, time off, attendance, expenses, payroll, recruitment.

Conventions (paths, filters, paging, errors, actions, webhooks) are in [../12-api-spec.md](../12-api-spec.md). Every resource below lists the **ERP model** and **ERPNext document type** it corresponds to, the **fields** to expose (our camelCase name, type, required, what it points to), the **actions** that change state, and whether **Meloo has the app and the API today**. Field lists come from the live demo and the ERPNext source and are the starting point for each resource's schema; trim and rename in the module's own service, never copy their wording.

## `/api/v1/employees`: Employee

- ERP: `hr.employee` · ERPNext: `Employee`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/employees/{id}/archive`, `POST /api/v1/employees/{id}/invite`, `POST /api/v1/employees/{id}/start-contract`, `POST /api/v1/employees/{id}/end-contract`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `reviewState` | enum | yes | 1_reviewed, 2_to_review, 3_anomaly |
| `versionIds` | list | yes | `hr.version` |
| `active` | boolean |  |  |
| `additionalNote` | text |  |  |
| `barcode` | text |  |  |
| `billableTimeTarget` | decimal |  |  |
| `birthday` | date |  |  |
| `birthdayPublicDisplay` | boolean |  |  |
| `certificate` | enum |  | graduate, bachelor, master, doctor, other |
| `coachId` | ref |  | `hr.employee` |
| `contractTemplateId` | ref |  | `hr.version` |
| `countryOfBirth` | ref |  | `res.country` |
| `dateToReview` | datetime |  |  |
| `drivingLicenseName` | text |  |  |
| `emergencyContact` | text |  |  |
| `emergencyPhone` | text |  |  |
| `expenseManagerId` | ref |  | `res.users` |
| `externalCode` | text |  |  |
| `fridayLocationId` | ref |  | `hr.work.location` |
| `hourlyCost` | money |  |  |
| `hrEmployeeCertificateFolderId` | ref |  | `documents.document` |
| `hrEmployeeFolderId` | ref |  | `documents.document` |
| `hrEmployeePayrollFolderId` | ref |  | `documents.document` |
| `internetInvoiceName` | text |  |  |
| `l10nUsSsn` | text |  |  |
| `lang` | enum |  | en_US |
| `lastValidatedTimesheetDate` | date |  |  |
| `leaveManagerId` | ref |  | `res.users` |
| `legalName` | text |  |  |
| `mobilePhone` | text |  |  |
| `mondayLocationId` | ref |  | `hr.work.location` |
| `name` | text |  |  |
| `parentId` | ref |  | `hr.employee` |
| `permitNo` | text |  |  |
| `pin` | text |  |  |
| `placeOfBirth` | text |  |  |
| `privateEmail` | text |  |  |
| `privatePhone` | text |  |  |
| `registrationNumber` | text |  |  |
| `saturdayLocationId` | ref |  | `hr.work.location` |
| `simCardName` | text |  |  |
| `studyField` | text |  |  |
| `sundayLocationId` | ref |  | `hr.work.location` |
| `thursdayLocationId` | ref |  | `hr.work.location` |
| `timesheetManagerId` | ref |  | `res.users` |

_Showing 45 of 68 stored fields; the rest are computed or technical._

**ERPNext `Employee`**: `first_name`* (data), `company`* (link→Company), `status`* (select), `gender`* (link→Gender), `date_of_birth`* (date), `date_of_joining`* (date), `naming_series` (select), `salutation` (link→Salutation), `middle_name` (data), `last_name` (data), `employee_name` (data), `employee_number` (data), `emergency_phone_number` (data), `person_to_be_contacted` (data), `relation` (data), `user_id` (link→User), `create_user_permission` (check), `create_user_automatically` (check), `scheduled_confirmation_date` (date), `final_confirmation_date` (date), `contract_end_date` (date), `notice_number_of_days` (int), `date_of_retirement` (date), `department` (link→Department), `designation` (link→Designation), `reports_to` (link→Employee), `branch` (link→Branch), `holiday_list` (link→Holiday List) … 37 more
(`*` = required.)


## `/api/v1/departments`: Department

- ERP: `hr.department` · ERPNext: `Department`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `managerId` | ref |  | `hr.employee` |
| `note` | text |  |  |
| `parentId` | ref |  | `hr.department` |
| `childIds` | list |  | `hr.department` |
| `jobsIds` | list |  | `hr.job` |
| `planIds` | list |  | `mail.activity.plan` |
| `masterDepartmentId` (read-only) | ref |  | `hr.department` |

**ERPNext `Department`**: `department_name`* (data), `company`* (link→Company), `parent_department` (link→Department), `is_group` (check), `disabled` (check)
(`*` = required.)


## `/api/v1/job-positions`: Job position

- ERP: `hr.job` · ERPNext: `Designation`, `Job Opening`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/job-positions/{id}/publish`, `POST /api/v1/job-positions/{id}/unpublish`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `paymentInterval` | enum | yes | hourly, daily, weekly, biweekly, monthly, yearly |
| `active` | boolean |  |  |
| `addressId` | ref |  | `res.partner` |
| `contractTemplateId` | ref |  | `hr.version` |
| `departmentId` | ref |  | `hr.department` |
| `description` | html |  |  |
| `employeeTypeId` | ref |  | `hr.employee.type` |
| `expectedDegree` | ref |  | `hr.recruitment.degree` |
| `industryId` | ref |  | `res.partner.industry` |
| `jobDetails` | html |  |  |
| `noOfRecruitment` | integer |  |  |
| `publishOn` | datetime |  |  |
| `publishedDate` | datetime |  |  |
| `recruiterId` | ref |  | `hr.employee` |
| `requirements` | text |  |  |
| `salaryMax` | money |  |  |
| `salaryMin` | money |  |  |
| `seoName` | text |  |  |
| `applicationIds` | list |  | `hr.applicant` |
| `employeeIds` | list |  | `hr.employee` |
| `favoriteRecruiterIds` | refs |  | `hr.employee` |
| `interviewerIds` | refs |  | `res.users` |
| `jobSkillIds` | list |  | `hr.job.skill` |
| `tagIds` | refs |  | `hr.job.tag` |
| `managerId` (read-only) | ref |  | `hr.employee` |
| `noOfHiredEmployee` (read-only) | integer |  |  |

**ERPNext `Designation`**: `designation_name`* (data), `description` (text)
(`*` = required.)


## `/api/v1/employee-types`: Employee type

- ERP: `hr.employee.type` · ERPNext: `Employment Type`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `code` | text |  |  |
| `countryId` | ref |  | `res.country` |
| `payrollAutoPost` | boolean |  |  |
| `payrollClosingDate` | enum |  | 22, 23, 24, 25, 26, 27, 28, 29… |
| `employeeIds` | list |  | `hr.employee` |


## `/api/v1/work-locations`: Work location

- ERP: `hr.work.location` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `locationType` | enum | yes | home, office, other |
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `addressId` | ref |  | `res.partner` |
| `locationNumber` | text |  |  |


## `/api/v1/working-schedules`: Working schedule

- ERP: `resource.calendar` · ERPNext: `Holiday List`, `Shift Type`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `calendarType` | enum | yes | fixed, variable, undefined |
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `daysPerWeek` | decimal |  |  |
| `fullTimeRequiredHours` | decimal |  |  |
| `hoursPerDay` | decimal |  |  |
| `hoursPerWeek` | decimal |  |  |
| `leaveAccrualPlanId` | ref |  | `hr.leave.accrual.plan` |
| `referenceCalendarId` | ref |  | `resource.calendar` |
| `attendanceIds` | list |  | `resource.calendar.attendance` |
| `globalLeaveIds` | list |  | `resource.calendar.leaves` |
| `leaveIds` | list |  | `resource.calendar.leaves` |
| `workTimeRate` (read-only) | decimal |  |  |

**Nested `lines` (resource.calendar.attendance)**

| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `calendarId` | ref | yes | `resource.calendar` |
| `dayofweek` | enum | yes | 0, 1, 2, 3, 4, 5 |
| `hourFrom` | decimal | yes |  |
| `hourTo` | decimal | yes |  |
| `date` | date |  |  |
| `durationHours` | decimal |  |  |
| `recurrency` | boolean |  |  |
| `recurrencyEndType` | enum |  | forever, times, date |
| `recurrencyInterval` | integer |  |  |
| `recurrencyType` | enum |  | days, weeks |
| `recurrencyUntil` | date |  |  |
| `workEntryTypeId` | ref |  | `hr.work.entry.type` |
| `categoryOptionsIds` | refs |  | `hr.salary.rule.category` |
| `dayPeriod` | enum |  | morning, afternoon, full_day |

**ERPNext `Holiday List`**: `holiday_list_name`* (data), `from_date`* (date), `to_date`* (date), `total_holidays` (float), `weekly_off` (select), `holidays` (table→Holiday), `color` (color), `country` (autocomplete), `subdivision` (autocomplete), `is_half_day` (check)
(`*` = required.)


## `/api/v1/skills`: Skill

- ERP: `hr.skill` · ERPNext: `Skill`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `skillTypeId` | ref | yes | `hr.skill.type` |


## `/api/v1/leave-requests`: Time off request

- ERP: `hr.leave` · ERPNext: `Leave Application`
- Meloo today: app not built; API planned

- States (`state`): confirm → refuse → validate1 → validate → cancel

- Actions: `POST /api/v1/leave-requests/{id}/approve`, `POST /api/v1/leave-requests/{id}/validate`, `POST /api/v1/leave-requests/{id}/refuse`, `POST /api/v1/leave-requests/{id}/cancel`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `employeeId` | ref | yes | `hr.employee` |
| `payslipState` | enum | yes | normal, done, blocked |
| `workEntryTypeId` | ref | yes | `hr.work.entry.type` |
| `departmentId` | ref |  | `hr.department` |
| `meetingId` | ref |  | `calendar.event` |
| `notes` | text |  |  |
| `numberOfHours` | decimal |  |  |
| `privateName` | text |  |  |
| `requestDateFrom` | date |  |  |
| `requestDateFromPeriod` | enum |  | am, pm |
| `requestDateTo` | date |  |  |
| `requestDateToPeriod` | enum |  | am, pm |
| `requestDuration` | enum |  | full, am, pm, specific |
| `requestHourFrom` | decimal |  |  |
| `requestHourTo` | decimal |  |  |
| `resourceCalendarId` | ref |  | `resource.calendar` |
| `sourceLeaveId` | ref |  | `hr.leave` |
| `state` | enum |  | confirm, refuse, validate1, validate, cancel |
| `timeRuleId` | ref |  | `hr.time.rule` |
| `attachmentIds` | list |  | `ir.attachment` |
| `categoryOptionsIds` | refs |  | `hr.salary.rule.category` |
| `outputLeaveIds` | list |  | `hr.leave` |
| `timesheetIds` | list |  | `account.analytic.line` |
| `employeeCompanyId` (read-only) | ref |  | `res.company` |
| `employeeTypeId` (read-only) | ref |  | `hr.employee.type` |
| `firstApproverId` (read-only) | ref |  | `hr.employee` |
| `jobId` (read-only) | ref |  | `hr.job` |
| `numberOfDays` (read-only) | decimal |  |  |
| `secondApproverId` (read-only) | ref |  | `hr.employee` |
| `structureTypeId` (read-only) | ref |  | `hr.payroll.structure.type` |
| `ownerId` (read-only) | ref |  | `res.users` |


## `/api/v1/leave-allocations`: Time off allocation

- ERP: `hr.leave.allocation` · ERPNext: `Leave Allocation`
- Meloo today: app not built; API planned

- States (`state`): confirm → refuse → validate1 → validate

- Actions: `POST /api/v1/leave-allocations/{id}/approve`, `POST /api/v1/leave-allocations/{id}/refuse`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `dateFrom` | date | yes |  |
| `employeeId` | ref | yes | `hr.employee` |
| `workEntryTypeId` | ref | yes | `hr.work.entry.type` |
| `accrualPlanId` | ref |  | `hr.leave.accrual.plan` |
| `carriedOverDaysExpirationDate` | date |  |  |
| `dateTo` | date |  |  |
| `departmentId` | ref |  | `hr.department` |
| `lastAccrual` | date |  |  |
| `lastcall` | date |  |  |
| `name` | text |  |  |
| `nextcall` | date |  |  |
| `notes` | text |  |  |
| `numberOfDays` | decimal |  |  |
| `numberOfHours` | decimal |  |  |
| `previousCarryoverNumberOfDays` | decimal |  |  |
| `yearlyAccruedDays` | decimal |  |  |
| `approverId` (read-only) | ref |  | `hr.employee` |
| `employeeCompanyId` (read-only) | ref |  | `res.company` |
| `managerId` (read-only) | ref |  | `hr.employee` |
| `secondApproverId` (read-only) | ref |  | `hr.employee` |
| `state` (read-only) | enum |  | confirm, refuse, validate1, validate |


## `/api/v1/leave-types`: Time off type

- ERP: `hr.leave.type` · ERPNext: `Leave Type`
- Meloo today: app not built; API planned


_ERP model not exposed in the demo user's menus; design from ERPNext below and the app's own needs._


## `/api/v1/accrual-plans`: Accrual plan

- ERP: `hr.leave.accrual.plan` · ERPNext: `Leave Policy`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `accruedGainTime` | enum | yes | start, end |
| `carryoverDate` | enum | yes | year_start, allocation, other |
| `name` | text | yes |  |
| `transitionMode` | enum | yes | immediately, end_of_accrual |
| `active` | boolean |  |  |
| `addedValueType` | enum |  | day, hour |
| `carryoverDay` | enum |  | 1, 2, 3, 4, 5, 6, 7, 8… |
| `carryoverMonth` | enum |  | 1, 2, 3, 4, 5, 6, 7, 8… |
| `workEntryTypeId` | ref |  | `hr.work.entry.type` |
| `allocationIds` | list |  | `hr.leave.allocation` |
| `levelIds` | list |  | `hr.leave.accrual.level` |

**Nested `lines` (hr.leave.accrual.level)**

| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `accrualPlanId` | ref | yes | `hr.leave.accrual.plan` |
| `accrualValidityType` | enum | yes | day, month |
| `actionWithUnusedAccruals` | enum | yes | lost, all |
| `addedValue` | decimal | yes |  |
| `addedValueType` | enum | yes | day, hour |
| `carryoverOptions` | enum | yes | unlimited, limited |
| `frequency` | enum | yes | hourly, daily, weekly, bimonthly, monthly, biyearly |
| `milestoneDate` | enum | yes | creation, after |
| `startType` | enum | yes | day, month, year |
| `weekDay` | enum | yes | 0, 1, 2, 3, 4, 5 |
| `accrualValidity` | boolean |  |  |
| `capAccruedTime` | boolean |  |  |
| `capAccruedTimeYearly` | boolean |  |  |
| `firstDay` | enum |  | 1, 2, 3, 4, 5, 6 |
| `firstMonth` | enum |  | 1, 2, 3, 4, 5, 6 |
| `firstMonthDay` | enum |  | 1, 2, 3, 4, 5, 6 |
| `maxCarriedoverDuration` | integer |  |  |
| `maximumLeave` | decimal |  |  |
| `maximumLeaveYearly` | decimal |  |  |
| `secondDay` | enum |  | 1, 2, 3, 4, 5, 6 |
| `secondMonth` | enum |  | 7, 8, 9, 10, 11, 12 |
| `secondMonthDay` | enum |  | 1, 2, 3, 4, 5, 6 |


## `/api/v1/company-holidays`: Company holiday

- ERP: `resource.calendar.leaves` · ERPNext: `Holiday List`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `dateFrom` | datetime | yes |  |
| `dateTo` | datetime | yes |  |
| `calendarId` | ref |  | `resource.calendar` |
| `countAs` | enum |  | absence, working_time |
| `elligibleForAccrualRate` | boolean |  |  |
| `holidayId` | ref |  | `hr.leave` |
| `name` | text |  |  |
| `workEntryTypeId` | ref |  | `hr.work.entry.type` |
| `categoryOptionsIds` | refs |  | `hr.salary.rule.category` |
| `timesheetIds` | list |  | `account.analytic.line` |

**ERPNext `Holiday List`**: `holiday_list_name`* (data), `from_date`* (date), `to_date`* (date), `total_holidays` (float), `weekly_off` (select), `holidays` (table→Holiday), `color` (color), `country` (autocomplete), `subdivision` (autocomplete), `is_half_day` (check)
(`*` = required.)


## `/api/v1/attendance`: Attendance

- ERP: `hr.attendance` · ERPNext: `Attendance`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/attendance/{id}/check-in`, `POST /api/v1/attendance/{id}/check-out`


_ERP model not exposed in the demo user's menus; design from ERPNext below and the app's own needs._


## `/api/v1/expenses`: Expense

- ERP: `hr.expense` · ERPNext: `Expense Claim`
- Meloo today: app not built; API planned

- States (`state`): draft → submitted → approved → posted → in_payment → paid → refused

- Actions: `POST /api/v1/expenses/{id}/submit`, `POST /api/v1/expenses/{id}/approve`, `POST /api/v1/expenses/{id}/refuse`, `POST /api/v1/expenses/{id}/post`, `POST /api/v1/expenses/{id}/reset`, `POST /api/v1/expenses/{id}/split`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `paymentMode` | enum | yes | own_account, company_account, payslip_account |
| `quantity` | decimal | yes |  |
| `unitPrice` (read-only) | decimal | yes |  |
| `accountId` | ref |  | `account.account` |
| `attachReceiptsToInvoice` | boolean |  |  |
| `date` | date |  |  |
| `description` | text |  |  |
| `employeeId` | ref |  | `hr.employee` |
| `existingBillId` | ref |  | `account.move` |
| `formerSheetId` | integer |  |  |
| `name` | text |  |  |
| `paymentMethodLineId` | ref |  | `account.payment.method.line` |
| `productId` | ref |  | `product.product` |
| `refundInPayslip` | boolean |  |  |
| `saleOrderId` | ref |  | `sale.order` |
| `sample` | boolean |  |  |
| `splitExpenseOriginId` | ref |  | `hr.expense` |
| `totalAmount` | money |  |  |
| `totalAmountCurrency` | money |  |  |
| `vendorId` | ref |  | `res.partner` |
| `attachmentIds` | list |  | `ir.attachment` |
| `taxIds` | refs |  | `account.tax` |
| `accountMoveId` (read-only) | ref |  | `account.move` |
| `approvalState` (read-only) | enum |  | submitted, approved, refused |
| `departmentId` (read-only) | ref |  | `hr.department` |
| `managerId` (read-only) | ref |  | `res.users` |
| `payslipId` (read-only) | ref |  | `hr.payslip` |
| `unitId` (read-only) | ref |  | `uom.uom` |
| `saleOrderLineId` (read-only) | ref |  | `sale.order.line` |
| `state` (read-only) | enum |  | draft, submitted, approved, posted, in_payment, paid, refused |
| `taxAmount` (read-only) | money |  |  |
| `taxAmountCurrency` (read-only) | money |  |  |
| `untaxedAmount` (read-only) | money |  |  |
| `untaxedAmountCurrency` (read-only) | money |  |  |


## `/api/v1/payslips`: Payslip

- ERP: `hr.payslip` · ERPNext: `Salary Slip`
- Meloo today: app not built; API planned

- States (`state`): draft → validated → paid → cancel

- Actions: `POST /api/v1/payslips/{id}/compute`, `POST /api/v1/payslips/{id}/validate`, `POST /api/v1/payslips/{id}/pay`, `POST /api/v1/payslips/{id}/correct`, `POST /api/v1/payslips/{id}/set-to-draft`, `POST /api/v1/payslips/{id}/send`, `POST /api/v1/payslips/{id}/cancel`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `dateFrom` | date | yes |  |
| `dateTo` | date | yes |  |
| `employeeId` | ref | yes | `hr.employee` |
| `computeDate` | date |  |  |
| `creditNote` | boolean |  |  |
| `date` | date |  |  |
| `doneDate` | datetime |  |  |
| `edited` | boolean |  |  |
| `ignoreWorkedDayLines` | boolean |  |  |
| `nachaEffectiveDate` | date |  |  |
| `negativeNetToReport` | money |  |  |
| `note` | html |  |  |
| `originPayslipId` | ref |  | `hr.payslip` |
| `paid` | boolean |  |  |
| `paidDate` | date |  |  |
| `payrollConfigId` | ref |  | `payroll.config.settings` |
| `payslipRunId` | ref |  | `hr.payslip.run` |
| `queuedForPdf` | boolean |  |  |
| `structId` | ref |  | `hr.payroll.structure` |
| `title` | text |  |  |
| `versionId` | ref |  | `hr.version` |
| `expenseIds` | list |  | `hr.expense` |
| `inputLineIds` | list |  | `hr.payslip.input` |
| `lineIds` | list |  | `hr.payslip.line` |
| `relatedPayslipIds` | list |  | `hr.payslip` |
| `salaryAttachmentIds` | refs |  | `hr.salary.attachment` |
| `workedDaysLineIds` | list |  | `hr.payslip.worked_days` |
| `basicWage` (read-only) | money |  |  |
| `departmentId` (read-only) | ref |  | `hr.department` |
| `employeeTypeId` (read-only) | ref |  | `hr.employee.type` |
| `employerCost` (read-only) | money |  |  |
| `grossWage` (read-only) | money |  |  |
| `jobId` (read-only) | ref |  | `hr.job` |
| `moveId` (read-only) | ref |  | `account.move` |
| `netWage` (read-only) | money |  |  |
| `paymentReportDate` (read-only) | date |  |  |
| `paymentReportFilename` (read-only) | text |  |  |
| `schedulePay` (read-only) | enum |  | annually, semi-annually, quarterly, bi-monthly, monthly, semi-monthly, bi-weekly, weekly… |
| `state` (read-only) | enum |  | draft, validated, paid, cancel |
| `stateDisplay` (read-only) | enum |  | 01_error, 02_warning, 03_draft, 04_validated, 05_paid, 06_cancel |
| `sumWorkedDays` (read-only) | decimal |  |  |
| `sumWorkedHours` (read-only) | decimal |  |  |

**Nested `lines` (hr.payslip.line)**

| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `employeeId` | ref | yes | `hr.employee` |
| `salaryRuleId` | ref | yes | `hr.salary.rule` |
| `slipId` | ref | yes | `hr.payslip` |
| `versionId` | ref | yes | `hr.version` |
| `amount` | money |  |  |
| `customName` | text |  |  |
| `manuallyModified` | boolean |  |  |
| `quantity` | decimal |  |  |
| `rate` | decimal |  |  |
| `total` | money |  |  |
| `ytd` | money |  |  |
| `dateFrom` | date |  |  |
| `dateTo` | date |  |  |
| `employerCost` | money |  |  |

**Nested `lines` (hr.payslip.input)**

| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `payslipId` | ref | yes | `hr.payslip` |
| `salaryRuleId` | ref | yes | `hr.salary.rule` |
| `amount` | decimal |  |  |
| `name` | text |  |  |

**Nested `lines` (hr.payslip.worked_days)**

| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `payslipId` | ref | yes | `hr.payslip` |
| `versionId` | ref | yes | `hr.version` |
| `workEntryTypeId` | ref | yes | `hr.work.entry.type` |
| `amount` | money |  |  |
| `customName` | text |  |  |
| `numberOfDays` | decimal |  |  |
| `numberOfHours` | decimal |  |  |
| `ytd` | money |  |  |
| `categoryOptionsIds` | refs |  | `hr.salary.rule.category` |
| `dateFrom` | date |  |  |
| `employeeId` | ref |  | `hr.employee` |
| `fte` | decimal |  |  |


## `/api/v1/pay-runs`: Pay run

- ERP: `hr.payslip.run` · ERPNext: `Payroll Entry`
- Meloo today: app not built; API planned

- States (`state`): 00_draft → 01_ready → 02_close → 03_paid → 04_cancel

- Actions: `POST /api/v1/pay-runs/{id}/generate`, `POST /api/v1/pay-runs/{id}/validate`, `POST /api/v1/pay-runs/{id}/pay`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `dateEnd` | date | yes |  |
| `dateStart` | date | yes |  |
| `name` | text | yes |  |
| `structureId` | ref | yes | `hr.payroll.structure` |
| `state` (read-only) | enum | yes | 00_draft, 01_ready, 02_close, 03_paid, 04_cancel |
| `active` | boolean |  |  |
| `nachaEffectiveDate` | date |  |  |
| `employeeTypeIds` | refs |  | `hr.employee.type` |
| `slipIds` | list |  | `hr.payslip` |
| `grossSum` (read-only) | money |  |  |
| `moveId` (read-only) | ref |  | `account.move` |
| `netSum` (read-only) | money |  |  |
| `paymentReportDate` (read-only) | date |  |  |
| `paymentReportFilename` (read-only) | text |  |  |


## `/api/v1/salary-structures`: Salary structure

- ERP: `hr.payroll.structure` · ERPNext: `Salary Structure`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `typeId` | ref | yes | `hr.payroll.structure.type` |
| `active` | boolean |  |  |
| `code` | text |  |  |
| `countryId` | ref |  | `res.country` |
| `hideBasicOnPdf` | boolean |  |  |
| `journalId` | ref |  | `account.journal` |
| `note` | html |  |  |
| `payslipName` | text |  |  |
| `reportId` | ref |  | `ir.actions.report` |
| `ytdComputation` | boolean |  |  |
| `employeeTypeIds` | refs |  | `hr.employee.type` |
| `ruleIds` | refs |  | `hr.salary.rule` |


## `/api/v1/salary-rules`: Salary rule

- ERP: `hr.salary.rule` · ERPNext: `Salary Component`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `amountSelect` | enum | yes | percentage, property_input, fix, code |
| `code` | text | yes |  |
| `conditionPython` | text | yes |  |
| `conditionSelect` | enum | yes | none, property_input, domain, python |
| `name` | text | yes |  |
| `structIds` | refs | yes | `hr.payroll.structure` |
| `accountCredit` | ref |  | `account.account` |
| `accountDebit` | ref |  | `account.account` |
| `active` | boolean |  |  |
| `amountFix` | decimal |  |  |
| `amountPercentage` | decimal |  |  |
| `amountPercentageBase` | text |  |  |
| `amountPythonCompute` | text |  |  |
| `appearsOnEmployeeCostDashboard` | boolean |  |  |
| `appearsOnPayslip` | enum |  | always, never, non_zero |
| `bold` | boolean |  |  |
| `conditionDomain` | text |  |  |
| `countryId` | ref |  | `res.country` |
| `employeeMoveLine` | boolean |  |  |
| `explanationTemplate` | text |  |  |
| `hideAmount` | boolean |  |  |
| `indented` | boolean |  |  |
| `inputDefaultValue` | decimal |  |  |
| `inputName` | text |  |  |
| `inputSection` | ref |  | `hr.salary.rule.section` |
| `inputSelectedByDefault` | boolean |  |  |
| `inputSuffix` | text |  |  |
| `inputUsageEmployee` | boolean |  |  |
| `inputUsagePayslip` | boolean |  |  |
| `italic` | boolean |  |  |
| `notComputedInNet` | boolean |  |  |
| `note` | html |  |  |
| `contactId` | ref |  | `res.partner` |
| `quantity` | text |  |  |
| `roundOfComputation` | integer |  |  |
| `spaceAbove` | boolean |  |  |
| `splitMoveLines` | boolean |  |  |
| `title` | boolean |  |  |
| `underline` | boolean |  |  |
| `userInstructions` | html |  |  |
| `categoryIds` | refs |  | `hr.salary.rule.category` |
| `creditTagIds` | refs |  | `account.account.tag` |
| `debitTagIds` | refs |  | `account.account.tag` |


## `/api/v1/salary-rule-parameters`: Rule parameter

- ERP: `hr.rule.parameter` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `code` | text | yes |  |
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `countryId` | ref |  | `res.country` |
| `description` | html |  |  |
| `parameterVersionIds` | list |  | `hr.rule.parameter.value` |


## `/api/v1/applicants`: Applicant

- ERP: `hr.applicant` · ERPNext: `Job Applicant`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/applicants/{id}/refuse`, `POST /api/v1/applicants/{id}/restore`, `POST /api/v1/applicants/{id}/generate-offer`, `POST /api/v1/applicants/{id}/create-employee`, `POST /api/v1/applicants/{id}/schedule-interview`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `kanbanState` | enum | yes | normal, done, waiting, blocked |
| `schedulePay` | enum | yes | hourly, daily, weekly, biweekly, monthly, yearly |
| `active` | boolean |  |  |
| `applicantNotes` | html |  |  |
| `availability` | date |  |  |
| `dateClosed` | datetime |  |  |
| `dateLastStageUpdate` | datetime |  |  |
| `departmentId` | ref |  | `hr.department` |
| `emailFrom` | text |  |  |
| `employeeId` | ref |  | `hr.employee` |
| `jobId` | ref |  | `hr.job` |
| `lastStageId` | ref |  | `hr.recruitment.stage` |
| `linkedinProfile` | text |  |  |
| `contactId` | ref |  | `res.partner` |
| `partnerName` | text |  |  |
| `partnerPhone` | text |  |  |
| `poolApplicantId` | ref |  | `hr.applicant` |
| `priority` | enum |  | 0, 1, 2, 3 |
| `probability` | decimal |  |  |
| `recruiterId` | ref |  | `hr.employee` |
| `refuseDate` | datetime |  |  |
| `refuseReasonId` | ref |  | `hr.applicant.refuse.reason` |
| `salaryExpected` | money |  |  |
| `salaryExpectedExtra` | text |  |  |
| `salaryProposed` | money |  |  |
| `salaryProposedExtra` | text |  |  |
| `stageId` | ref |  | `hr.recruitment.stage` |
| `typeId` | ref |  | `hr.recruitment.degree` |
| `applicantSkillIds` | list |  | `hr.applicant.skill` |
| `attachmentIds` | list |  | `ir.attachment` |
| `categIds` | refs |  | `hr.applicant.category` |
| `interviewerIds` | refs |  | `res.users` |
| `linkedApplicantIds` | list |  | `hr.applicant` |
| `meetingIds` | list |  | `calendar.event` |
| `proposedContracts` | refs |  | `hr.version` |
| `salaryOfferIds` | list |  | `hr.contract.salary.offer` |
| `talentPoolIds` | refs |  | `hr.talent.pool` |
| `degreeScore` (read-only) | integer |  |  |
| `delayClose` (read-only) | decimal |  |  |
| `matchingScore` (read-only) | integer |  |  |
| `skillsScore` (read-only) | integer |  |  |


## `/api/v1/recruitment-stages`: Recruitment stage

- ERP: `hr.recruitment.stage` · ERPNext: `Job Applicant`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `fold` | boolean |  |  |
| `hiredStage` | boolean |  |  |
| `requirements` | text |  |  |
| `rottingThresholdDays` | integer |  |  |
| `templateId` | ref |  | `mail.template` |
| `jobIds` | refs |  | `hr.job` |

