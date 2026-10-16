# API: Sales

Quotations, orders, templates, teams, delivery, subscriptions.

Conventions (paths, filters, paging, errors, actions, webhooks) are in [../12-api-spec.md](../12-api-spec.md). Every resource below lists the **ERP model** and **ERPNext document type** it corresponds to, the **fields** to expose (our camelCase name, type, required, what it points to), the **actions** that change state, and whether **Meloo has the app and the API today**. Field lists come from the live demo and the ERPNext source and are the starting point for each resource's schema; trim and rename in the module's own service, never copy their wording.

## `/api/v1/quotations`: Quotation / sales order

- ERP: `sale.order` · ERPNext: `Quotation`, `Sales Order`
- Meloo today: app built; API planned

- States (`state`): draft → sent → sale → cancel

- Actions: `POST /api/v1/quotations/{id}/send`, `POST /api/v1/quotations/{id}/confirm`, `POST /api/v1/quotations/{id}/cancel`, `POST /api/v1/quotations/{id}/reset-to-draft`, `POST /api/v1/quotations/{id}/lock`, `POST /api/v1/quotations/{id}/unlock`, `POST /api/v1/quotations/{id}/create-invoice`, `POST /api/v1/quotations/{id}/create-delivery`, `POST /api/v1/quotations/{id}/share-link`, `POST /api/v1/quotations/{id}/duplicate`, `POST /api/v1/quotations/{id}/upsell`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `orderDate` | datetime | yes |  |
| `documentTaxMode` | enum | yes | tax_excluded, tax_included |
| `name` | text | yes |  |
| `contactId` | ref | yes | `res.partner` |
| `invoiceContactId` | ref | yes | `res.partner` |
| `deliveryContactId` | ref | yes | `res.partner` |
| `pickingPolicy` | enum | yes | direct, one |
| `analyticAccountId` | ref |  | `account.analytic.account` |
| `carrierId` | ref |  | `delivery.carrier` |
| `clientOrderRef` | text |  |  |
| `closeReasonId` | ref |  | `sale.order.close.reason` |
| `promisedDate` | datetime |  |  |
| `endDate` | date |  |  |
| `fiscalPositionId` | ref |  | `account.fiscal.position` |
| `incoterm` | ref |  | `account.incoterms` |
| `incotermLocation` | text |  |  |
| `internalNote` | html |  |  |
| `invoiceOverages` | boolean |  |  |
| `invoicingClosed` | boolean |  |  |
| `journalId` | ref |  | `account.journal` |
| `lastReminderDate` | date |  |  |
| `locked` | boolean |  |  |
| `nextInvoiceDate` | date |  |  |
| `note` | html |  |  |
| `opportunityId` | ref |  | `crm.lead` |
| `origin` | text |  |  |
| `paymentException` | boolean |  |  |
| `paymentTermId` | ref |  | `account.payment.term` |
| `paymentTokenId` | ref |  | `payment.token` |
| `pendingTransaction` | boolean |  |  |
| `planId` | ref |  | `sale.subscription.plan` |
| `planningSlotId` | ref |  | `planning.slot` |
| `preferredPaymentMethodLineId` | ref |  | `account.payment.method.line` |
| `prepaymentPercent` | decimal |  |  |
| `pricelistId` | ref |  | `product.pricelist` |
| `projectId` | ref |  | `project.project` |
| `recomputeDeliveryPrice` | boolean |  |  |
| `reference` | text |  |  |
| `rentalReturnDate` | datetime |  |  |
| `rentalStartDate` | datetime |  |  |
| `reportGrids` | boolean |  |  |
| `saleOrderTemplateId` | ref |  | `sale.order.template` |
| `shippingWeight` | decimal |  |  |
| `startDate` | date |  |  |
| `subscriptionId` | ref |  | `sale.order` |

_Showing 45 of 76 stored fields; the rest are computed or technical._

**Nested `lines` (sale.order.line)**

| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `customerLead` | integer | yes |  |
| `orderId` | ref | yes | `sale.order` |
| `unitPrice` | decimal | yes |  |
| `qty` | decimal | yes |  |
| `calendarEventId` | ref |  | `calendar.event` |
| `collapseComposition` | boolean |  |  |
| `collapsePrices` | boolean |  |  |
| `comboItemId` | ref |  | `product.combo.item` |
| `discount` | decimal |  |  |
| `displayType` | enum |  | line_section, line_subsection, line_note, subscription_discount |
| `eventId` | ref |  | `event.event` |
| `eventSlotId` | ref |  | `event.slot` |
| `eventTicketId` | ref |  | `event.event.ticket` |
| `expenseId` | ref |  | `hr.expense` |
| `fsmLotId` | ref |  | `stock.lot` |
| `linkedLineId` | ref |  | `sale.order.line` |
| `linkedVirtualId` | text |  |  |
| `margin` | decimal |  |  |
| `marginPercent` | decimal |  |  |
| `name` | text |  |  |
| `planningSlotId` | ref |  | `planning.slot` |
| `productId` | ref |  | `product.product` |

**ERPNext `Quotation`** (submittable: draft → submitted → cancelled): `naming_series`* (select), `quotation_to`* (link→DocType), `company`* (link→Company), `transaction_date`* (date), `order_type`* (select), `currency`* (link→Currency), `conversion_rate`* (float), `selling_price_list`* (link→Price List), `price_list_currency`* (link→Currency), `plc_conversion_rate`* (float), `items`* (table→Quotation Item), `status`* (select), `party_name` (dynamic link), `amended_from` (link→Quotation), `revision_of` (link→Quotation), `valid_till` (date), `is_active` (check), `customer_address` (link→Address), `address_display` (text editor), `contact_person` (link→Contact), `contact_display` (small text), `contact_mobile` (small text), `shipping_address_name` (link→Address), `shipping_address` (text editor), `territory` (link→Territory), `ignore_pricing_rule` (check), `pricing_rules` (table→Pricing Rule Detail), `total_qty` (float) … 54 more
(`*` = required.)

**ERPNext `Sales Order`** (submittable: draft → submitted → cancelled): `naming_series`* (select), `customer`* (link→Customer), `order_type`* (select), `company`* (link→Company), `transaction_date`* (date), `currency`* (link→Currency), `conversion_rate`* (float), `selling_price_list`* (link→Price List), `price_list_currency`* (link→Currency), `plc_conversion_rate`* (float), `items`* (table→Sales Order Item), `status`* (select), `customer_name` (data), `delivery_date` (date), `po_no` (data), `po_date` (date), `tax_id` (data), `customer_address` (link→Address), `address_display` (text editor), `contact_person` (link→Contact), `contact_display` (small text), `contact_mobile` (small text), `company_address_display` (text editor), `company_address` (link→Address), `shipping_address_name` (link→Address), `shipping_address` (text editor), `shipping_contact_person` (link→Contact), `shipping_contact_display` (small text) … 74 more
(`*` = required.)


## `/api/v1/quotation-templates`: Quotation template

- ERP: `sale.order.template` · ERPNext: `Quotation Template`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `durationUnit` | enum | yes | month, year |
| `durationValue` | integer | yes |  |
| `name` | text | yes |  |
| `templateType` | enum | yes | quotation, section |
| `active` | boolean |  |  |
| `journalId` | ref |  | `account.journal` |
| `mailTemplateId` | ref |  | `mail.template` |
| `note` | html |  |  |
| `numberOfDays` | integer |  |  |
| `planId` | ref |  | `sale.subscription.plan` |
| `prepaymentPercent` | decimal |  |  |
| `shareTemplate` | boolean |  |  |
| `spreadsheetTemplateId` | ref |  | `sale.order.spreadsheet` |
| `quotationDocumentIds` | refs |  | `quotation.document` |
| `saleOrderTemplateLineIds` | list |  | `sale.order.template.line` |
| `teamIds` | refs |  | `crm.team` |

**Nested `lines` (sale.order.template.line)**

| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `qty` | decimal | yes |  |
| `saleOrderTemplateId` | ref | yes | `sale.order.template` |
| `collapseComposition` | boolean |  |  |
| `collapsePrices` | boolean |  |  |
| `discount` | decimal |  |  |
| `displayType` | enum |  | line_section, line_subsection, line_note |
| `name` | text |  |  |
| `unitPrice` | decimal |  |  |
| `productId` | ref |  | `product.product` |
| `unitId` | ref |  | `uom.uom` |
| `purchasePrice` | decimal |  |  |
| `sectionQty` | decimal |  |  |
| `sectionUomId` | ref |  | `uom.uom` |
| `productCustomAttributeValueIds` | list |  | `product.attribute.custom.value` |
| `productNoVariantAttributeValueIds` | refs |  | `product.template.attribute.value` |
| `taxIds` | refs |  | `account.tax` |


## `/api/v1/sales-teams`: Sales team

- ERP: `crm.team` · ERPNext: `Sales Person`, `Sales Team`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/sales-teams/{id}/assign-leads`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `assignmentDomain` | text |  |  |
| `assignmentOptout` | boolean |  |  |
| `ownerId` | ref |  | `res.users` |
| `crmTeamMemberAllIds` | list |  | `crm.team.member` |
| `crmTeamMemberIds` | list |  | `crm.team.member` |
| `favoriteUserIds` | refs |  | `res.users` |
| `posConfigIds` | list |  | `pos.config` |

**ERPNext `Sales Person`**: `sales_person_name`* (data), `is_group`* (check), `parent_sales_person` (link→Sales Person), `commission_rate` (percent), `enabled` (check), `employee` (link→Employee), `department` (link→Department), `targets` (table→Target Detail)
(`*` = required.)

**ERPNext `Sales Team`**: `sales_person`* (link→Sales Person), `allocated_percentage` (float), `allocated_amount` (currency), `commission_rate` (percent), `incentives` (currency)
(`*` = required.)


## `/api/v1/order-close-reasons`: Close reason

- ERP: `sale.order.close.reason` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `retentionButtonLink` | text |  |  |
| `retentionButtonText` | text |  |  |
| `retentionMessage` | html |  |  |


## `/api/v1/delivery-methods`: Delivery method

- ERP: `delivery.carrier` · ERPNext: `Shipping Rule`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `deliveryType` | enum | yes | base_on_rule, fixed |
| `invoicePolicy` | enum | yes | estimated, real |
| `name` | text | yes |  |
| `productId` | ref | yes | `product.product` |
| `active` | boolean |  |  |
| `allowCashOnDelivery` | boolean |  |  |
| `amount` | decimal |  |  |
| `carrierDescription` | text |  |  |
| `debugLogging` | boolean |  |  |
| `deliveryCalendarId` | ref |  | `resource.calendar` |
| `deliveryEstimateLeadDays` | integer |  |  |
| `deliveryEstimateRangeDays` | integer |  |  |
| `enableDeliveryEstimate` | boolean |  |  |
| `fixedMargin` | decimal |  |  |
| `fixedPrice` | decimal |  |  |
| `freeOver` | boolean |  |  |
| `integrationLevel` | enum |  | rate, rate_and_ship |
| `margin` | decimal |  |  |
| `maxVolume` | decimal |  |  |
| `maxWeight` | decimal |  |  |
| `prodEnvironment` | boolean |  |  |
| `publishOn` | datetime |  |  |
| `publishedDate` | datetime |  |  |
| `returnLabelOnDelivery` | boolean |  |  |
| `shippingInsurance` | integer |  |  |
| `countryIds` | refs |  | `res.country` |
| `excludedTagIds` | refs |  | `product.tag` |
| `mustHaveTagIds` | refs |  | `product.tag` |
| `priceRuleIds` | list |  | `delivery.price.rule` |
| `routeIds` | refs |  | `stock.route` |
| `stateIds` | refs |  | `res.country.state` |
| `zipPrefixIds` | refs |  | `delivery.zip.prefix` |

**ERPNext `Shipping Rule`**: `label`* (data), `company`* (link→Company), `account`* (link→Account), `disabled` (check), `shipping_rule_type` (select), `cost_center` (link→Cost Center), `calculate_based_on` (select), `shipping_amount` (currency), `conditions` (table→Shipping Rule Condition), `countries` (table→Shipping Rule Country), `project` (link→Project)
(`*` = required.)


## `/api/v1/subscription-plans`: Recurring plan

- ERP: `sale.subscription.plan` · ERPNext: `Subscription Plan`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `billingPeriodUnit` | enum | yes | week, month, year |
| `billingPeriodValue` | integer | yes |  |
| `name` | text | yes |  |
| `userClosableOptions` | enum | yes | at_date, end_of_period |
| `active` | boolean |  |  |
| `autoCloseLimit` | integer |  |  |
| `billingFirstDay` | boolean |  |  |
| `invoiceMailTemplateId` | ref |  | `mail.template` |
| `pausableByUser` | boolean |  |  |
| `userClosable` | boolean |  |  |
| `userExtend` | boolean |  |  |
| `userQuantity` | boolean |  |  |
| `relatedPlanId` | refs |  | `sale.subscription.plan` |
| `subscriptionRuleIds` | list |  | `product.pricelist.item` |

**ERPNext `Subscription Plan`**: `plan_name`* (data), `currency`* (link→Currency), `item`* (link→Item), `price_determination`* (select), `billing_interval`* (select), `billing_interval_count`* (int), `cost` (currency), `price_list` (link→Price List), `payment_gateway` (link→Payment Gateway Account), `cost_center` (link→Cost Center), `product_price_id` (data)
(`*` = required.)


## `/api/v1/subscriptions`: Subscription

- ERP: `sale.order` · ERPNext: `Subscription`
- Meloo today: app not built; API planned

- States (`state`): draft → sent → sale → cancel

- Actions: `POST /api/v1/subscriptions/{id}/renew`, `POST /api/v1/subscriptions/{id}/upsell`, `POST /api/v1/subscriptions/{id}/pause`, `POST /api/v1/subscriptions/{id}/close`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `orderDate` | datetime | yes |  |
| `documentTaxMode` | enum | yes | tax_excluded, tax_included |
| `name` | text | yes |  |
| `contactId` | ref | yes | `res.partner` |
| `invoiceContactId` | ref | yes | `res.partner` |
| `deliveryContactId` | ref | yes | `res.partner` |
| `pickingPolicy` | enum | yes | direct, one |
| `analyticAccountId` | ref |  | `account.analytic.account` |
| `carrierId` | ref |  | `delivery.carrier` |
| `clientOrderRef` | text |  |  |
| `closeReasonId` | ref |  | `sale.order.close.reason` |
| `promisedDate` | datetime |  |  |
| `endDate` | date |  |  |
| `fiscalPositionId` | ref |  | `account.fiscal.position` |
| `incoterm` | ref |  | `account.incoterms` |
| `incotermLocation` | text |  |  |
| `internalNote` | html |  |  |
| `invoiceOverages` | boolean |  |  |
| `invoicingClosed` | boolean |  |  |
| `journalId` | ref |  | `account.journal` |
| `lastReminderDate` | date |  |  |
| `locked` | boolean |  |  |
| `nextInvoiceDate` | date |  |  |
| `note` | html |  |  |
| `opportunityId` | ref |  | `crm.lead` |
| `origin` | text |  |  |
| `paymentException` | boolean |  |  |
| `paymentTermId` | ref |  | `account.payment.term` |
| `paymentTokenId` | ref |  | `payment.token` |
| `pendingTransaction` | boolean |  |  |
| `planId` | ref |  | `sale.subscription.plan` |
| `planningSlotId` | ref |  | `planning.slot` |
| `preferredPaymentMethodLineId` | ref |  | `account.payment.method.line` |
| `prepaymentPercent` | decimal |  |  |
| `pricelistId` | ref |  | `product.pricelist` |
| `projectId` | ref |  | `project.project` |
| `recomputeDeliveryPrice` | boolean |  |  |
| `reference` | text |  |  |
| `rentalReturnDate` | datetime |  |  |
| `rentalStartDate` | datetime |  |  |
| `reportGrids` | boolean |  |  |
| `saleOrderTemplateId` | ref |  | `sale.order.template` |
| `shippingWeight` | decimal |  |  |
| `startDate` | date |  |  |
| `subscriptionId` | ref |  | `sale.order` |

_Showing 45 of 76 stored fields; the rest are computed or technical._

**ERPNext `Subscription`**: `plans`* (table→Subscription Plan Detail), `party_type`* (link→DocType), `party`* (dynamic link), `generate_invoice_at`* (select), `status` (select), `cancelation_date` (date), `trial_period_start` (date), `trial_period_end` (date), `current_invoice_start` (date), `current_invoice_end` (date), `next_billing_period_start` (date), `next_billing_period_end` (date), `days_until_due` (int), `cancel_at_period_end` (check), `apply_additional_discount` (select), `additional_discount_percentage` (percent), `additional_discount_amount` (currency), `sales_tax_template` (link→Sales Taxes and Charges Template), `purchase_tax_template` (link→Purchase Taxes and Charges Template), `follow_calendar_months` (check), `generate_new_invoices_past_due_date` (check), `end_date` (date), `start_date` (date), `cost_center` (link→Cost Center), `company` (link→Company), `submit_invoice` (check), `number_of_days` (int)
(`*` = required.)

