# API: Calendar and appointments

Meetings, bookable slots.

Conventions (paths, filters, paging, errors, actions, webhooks) are in [../12-api-spec.md](../12-api-spec.md). Every resource below lists the **ERP model** and **ERPNext document type** it corresponds to, the **fields** to expose (our camelCase name, type, required, what it points to), the **actions** that change state, and whether **Meloo has the app and the API today**. Field lists come from the live demo and the ERPNext source and are the starting point for each resource's schema; trim and rename in the module's own service, never copy their wording.

## `/api/v1/calendar-events`: Meeting

- ERP: `calendar.event` · ERPNext: `Event`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/calendar-events/{id}/accept`, `POST /api/v1/calendar-events/{id}/decline`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `start` | datetime | yes |  |
| `stop` | datetime | yes |  |
| `active` | boolean |  |  |
| `allday` | boolean |  |  |
| `applicantId` | ref |  | `hr.applicant` |
| `appointmentBookerId` | ref |  | `res.partner` |
| `appointmentStatus` | enum |  | request, booked, attended, no_show, cancelled |
| `appointmentTypeId` | ref |  | `appointment.type` |
| `calendarId` | ref |  | `calendar.calendar` |
| `description` | html |  |  |
| `duration` | decimal |  |  |
| `followRecurrence` | boolean |  |  |
| `location` | text |  |  |
| `notes` | html |  |  |
| `opportunityId` | ref |  | `crm.lead` |
| `privacy` | enum |  | public, private, confidential, members_only |
| `recurrenceId` | ref |  | `calendar.recurrence` |
| `recurrency` | boolean |  |  |
| `requireAppointmentFeedbackMail` | boolean |  |  |
| `resId` | many2one_reference |  |  |
| `resModelId` | ref |  | `ir.model` |
| `startDate` | date |  |  |
| `stopDate` | date |  |  |
| `ownerId` | ref |  | `res.users` |
| `videocallChannelId` | ref |  | `discuss.channel` |
| `visitorId` | ref |  | `website.visitor` |
| `alarmIds` | refs |  | `calendar.alarm` |
| `appointmentAnswerInputIds` | list |  | `appointment.answer.input` |
| `attendeeIds` | list |  | `calendar.attendee` |
| `bookingLineIds` | list |  | `appointment.booking.line` |
| `categIds` | refs |  | `calendar.event.type` |
| `meetingActivityIds` | list |  | `mail.activity` |
| `partnerIds` | refs |  | `res.partner` |
| `saleOrderLineIds` | list |  | `sale.order.line` |
| `appointmentInviteId` (read-only) | ref |  | `appointment.invite` |


## `/api/v1/appointment-types`: Appointment type

- ERP: `appointment.type` · ERPNext: `Appointment Booking Settings`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/appointment-types/{id}/share`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `appointmentDuration` | decimal | yes |  |
| `appointmentTz` | enum | yes | Africa/Abidjan, Africa/Accra, Africa/Addis_Ababa, Africa/Algiers, Africa/Asmara, Africa/Asmera, Africa/Bamako, Africa/Bangui… |
| `maxScheduleDays` | integer | yes |  |
| `minCancellationHours` | decimal | yes |  |
| `minScheduleHours` | decimal | yes |  |
| `name` | text | yes |  |
| `scheduleBasedOn` | enum | yes | users, resources |
| `active` | boolean |  |  |
| `allowGuests` | boolean |  |  |
| `autoConfirm` | boolean |  |  |
| `bookedMailTemplateId` | ref |  | `mail.template` |
| `canceledMailTemplateId` | ref |  | `mail.template` |
| `category` | enum |  | recurring, punctual, custom, anytime |
| `endDatetime` | datetime |  |  |
| `eventVideocallSource` | enum |  | discuss |
| `feedbackMailTemplateId` | ref |  | `mail.template` |
| `hideDuration` | boolean |  |  |
| `hideTimezone` | boolean |  |  |
| `leadCreate` | boolean |  |  |
| `locationId` | ref |  | `res.partner` |
| `manageCapacity` | boolean |  |  |
| `manualConfirmationPercentage` | decimal |  |  |
| `maxBookings` | integer |  |  |
| `productId` | ref |  | `product.product` |
| `publishOn` | datetime |  |  |
| `publishedDate` | datetime |  |  |
| `responsibleId` | ref |  | `res.users` |
| `seoName` | text |  |  |
| `slotCreationInterval` | decimal |  |  |
| `slotIntervalCapacity` | integer |  |  |
| `startDatetime` | datetime |  |  |
| `userCapacity` | integer |  |  |
| `workHoursActivated` | boolean |  |  |
| `appointmentInviteIds` | refs |  | `appointment.invite` |
| `countryIds` | refs |  | `res.country` |
| `meetingIds` | list |  | `calendar.event` |
| `questionIds` | refs |  | `appointment.question` |
| `reminderIds` | refs |  | `calendar.alarm` |
| `slotIds` | list |  | `appointment.slot` |
| `staffUserIds` | refs |  | `res.users` |

**ERPNext `Appointment Booking Settings`**: `appointment_duration`* (int), `availability_of_slots` (table→Appointment Booking Slots), `number_of_agents` (int), `holiday_list` (link→Holiday List), `email_reminders` (check), `advance_booking_days` (int), `agent_list` (table multiselect), `enable_scheduling` (check), `success_redirect_url` (data), `verification_link_expiry_duration` (int), `enable_appointment_portal` (check), `action_for_expired_unverified_appointments` (select)
(`*` = required.)


## `/api/v1/appointment-resources`: Bookable resource

- ERP: `appointment.resource` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `capacity` | integer | yes |  |
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `description` | html |  |  |
| `resourceCalendarId` | ref |  | `resource.calendar` |
| `shareable` | boolean |  |  |
| `appointmentTypeIds` | refs |  | `appointment.type` |

