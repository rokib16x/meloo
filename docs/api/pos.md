# API: Point of sale

Sessions, orders, payments, floors, kitchen.

Conventions (paths, filters, paging, errors, actions, webhooks) are in [../12-api-spec.md](../12-api-spec.md). Every resource below lists the **ERP model** and **ERPNext document type** it corresponds to, the **fields** to expose (our camelCase name, type, required, what it points to), the **actions** that change state, and whether **Meloo has the app and the API today**. Field lists come from the live demo and the ERPNext source and are the starting point for each resource's schema; trim and rename in the module's own service, never copy their wording.

## `/api/v1/pos-configs`: Point of sale

- ERP: `pos.config` · ERPNext: `POS Profile`
- Meloo today: app built; API planned

- Actions: `POST /api/v1/pos-configs/{id}/open-session`, `POST /api/v1/pos-configs/{id}/archive`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `closingJournalId` | ref | yes | `account.journal` |
| `defaultPartnerId` | ref | yes | `res.partner` |
| `defaultProductId` | ref | yes | `product.product` |
| `downPaymentProductId` | ref | yes | `product.product` |
| `ifaceTaxIncluded` | enum | yes | subtotal, total |
| `name` | text | yes |  |
| `pickingPolicy` | enum | yes | direct, one |
| `pickingTypeId` | ref | yes | `stock.picking.type` |
| `selfOrderingMode` | enum | yes | nothing, consultation, mobile, kiosk |
| `selfOrderingPayAfter` | enum | yes | meal, each |
| `selfOrderingServiceMode` | enum | yes | counter, table, dynamic_qr |
| `active` | boolean |  |  |
| `amountAuthorizedDiff` | decimal |  |  |
| `autoValidateElectronicPayment` | boolean |  |  |
| `basicReceipt` | boolean |  |  |
| `cashRounding` | boolean |  |  |
| `crmTeamId` | ref |  | `crm.team` |
| `customEmail` | text |  |  |
| `customLogoName` | text |  |  |
| `customPhone` | text |  |  |
| `customReceiptAddress` | text |  |  |
| `customWebsite` | text |  |  |
| `customerDisplayBgImgName` | text |  |  |
| `defaultFiscalPositionId` | ref |  | `account.fiscal.position` |
| `defaultPresetId` | ref |  | `pos.preset` |
| `defaultScreen` | enum |  | tables, register |
| `discountPc` | decimal |  |  |
| `discountProductId` | ref |  | `product.product` |
| `email` | text |  |  |
| `fallbackNomenclatureId` | ref |  | `barcode.nomenclature` |
| `groupPosManagerId` | ref |  | `res.groups` |
| `groupPosUserId` | ref |  | `res.groups` |
| `ifaceBigScrollbars` | boolean |  |  |
| `ifaceDiscount` | boolean |  |  |
| `ifaceGroupByCateg` | boolean |  |  |
| `ifacePrintAuto` | boolean |  |  |
| `ifacePrintbill` | boolean |  |  |
| `ifaceTipproduct` | boolean |  |  |
| `journalId` | ref |  | `account.journal` |
| `limitCategories` | boolean |  |  |
| `manualDiscount` | boolean |  |  |
| `modulePosAppointment` | boolean |  |  |
| `modulePosAvatax` | boolean |  |  |
| `modulePosDiscount` | boolean |  |  |
| `modulePosHr` | boolean |  |  |

_Showing 45 of 102 stored fields; the rest are computed or technical._

**ERPNext `POS Profile`**: `company`* (link→Company), `payments`* (table→POS Payment Method), `currency`* (link→Currency), `write_off_account`* (link→Account), `write_off_cost_center`* (link→Cost Center), `warehouse`* (link→Warehouse), `write_off_limit`* (currency), `disabled` (check), `customer` (link→Customer), `country` (read only), `company_address` (link→Address), `applicable_for_users` (table→POS Profile User), `item_groups` (table→POS Item Group), `customer_groups` (table→POS Customer Group), `letter_head` (link→Letter Head), `tc_name` (link→Terms and Conditions), `select_print_heading` (link→Print Heading), `selling_price_list` (link→Price List), `account_for_change_amount` (link→Account), `income_account` (link→Account), `expense_account` (link→Account), `cost_center` (link→Cost Center), `taxes_and_charges` (link→Sales Taxes and Charges Template), `apply_discount_on` (select), `tax_category` (link→Tax Category), `print_format` (link→Print Format), `receipt_email_template` (link→Email Template), `ignore_pricing_rule` (check) … 16 more
(`*` = required.)


## `/api/v1/pos-sessions`: Session

- ERP: `pos.session` · ERPNext: `POS Opening Entry`, `POS Closing Entry`
- Meloo today: app built; API planned

- States (`state`): opening_control → opened → closing_control → closed

- Actions: `POST /api/v1/pos-sessions/{id}/open`, `POST /api/v1/pos-sessions/{id}/close`, `POST /api/v1/pos-sessions/{id}/post`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `configId` | ref | yes | `pos.config` |
| `ownerId` | ref | yes | `res.users` |
| `state` (read-only) | enum | yes | opening_control, opened, closing_control, closed |
| `closingNotes` | text |  |  |
| `employeeId` | ref |  | `hr.employee` |
| `openingNotes` | text |  |  |
| `updateStockAtClosing` | boolean |  |  |
| `correctionMoveIds` | list |  | `account.move` |
| `orderIds` | list |  | `pos.order` |
| `pickingIds` | list |  | `stock.picking` |
| `refundMoveIds` | list |  | `account.move` |
| `saleMoveIds` | list |  | `account.move` |
| `bankStatementId` (read-only) | ref |  | `account.bank.statement` |
| `name` (read-only) | text |  |  |

**ERPNext `POS Opening Entry`** (submittable: draft → submitted → cancelled): `period_start_date`* (datetime), `posting_date`* (date), `company`* (link→Company), `pos_profile`* (link→POS Profile), `user`* (link→User), `balance_details`* (table→POS Opening Entry Detail), `period_end_date` (date), `amended_from` (link→POS Opening Entry), `set_posting_date` (check), `pos_closing_entry` (data)
(`*` = required.)

**ERPNext `POS Closing Entry`** (submittable: draft → submitted → cancelled): `period_start_date`* (datetime), `period_end_date`* (datetime), `posting_date`* (date), `company`* (link→Company), `pos_profile`* (link→POS Profile), `user`* (link→User), `pos_opening_entry`* (link→POS Opening Entry), `posting_time`* (time), `payment_reconciliation` (table→POS Closing Entry Detail), `grand_total` (currency), `net_total` (currency), `total_quantity` (float), `taxes` (table→POS Closing Entry Taxes), `amended_from` (link→POS Closing Entry), `error_message` (small text), `pos_invoices` (table→POS Invoice Reference), `sales_invoices` (table→Sales Invoice Reference), `total_taxes_and_charges` (currency)
(`*` = required.)


## `/api/v1/pos-orders`: POS order

- ERP: `pos.order` · ERPNext: `POS Invoice`
- Meloo today: app built; API planned

- States (`state`): draft → cancel → paid → done

- Actions: `POST /api/v1/pos-orders/{id}/pay`, `POST /api/v1/pos-orders/{id}/invoice`, `POST /api/v1/pos-orders/{id}/refund`, `POST /api/v1/pos-orders/{id}/download-receipt`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `amountPaid` | money | yes |  |
| `amountReturn` (read-only) | money | yes |  |
| `taxTotal` (read-only) | money | yes |  |
| `total` (read-only) | money | yes |  |
| `name` (read-only) | text | yes |  |
| `configId` | ref |  | `pos.config` |
| `crmTeamId` | ref |  | `crm.team` |
| `deferInvoicePdf` | boolean |  |  |
| `email` | text |  |  |
| `employeeId` | ref |  | `hr.employee` |
| `fiscalPositionId` | ref |  | `account.fiscal.position` |
| `floatingOrderName` | text |  |  |
| `generalCustomerNote` | text |  |  |
| `internalNote` | text |  |  |
| `mobile` | text |  |  |
| `nextOnlinePaymentAmount` | decimal |  |  |
| `contactId` | ref |  | `res.partner` |
| `prepTime` | integer |  |  |
| `preparationTime` | decimal |  |  |
| `presetId` | ref |  | `pos.preset` |
| `presetTime` | datetime |  |  |
| `pricelistId` | ref |  | `product.pricelist` |
| `sessionId` | ref |  | `pos.session` |
| `shippingDate` | date |  |  |
| `source` | enum |  | pos, mobile, kiosk, online |
| `tableStandNumber` | text |  |  |
| `ticketCode` | text |  |  |
| `toInvoice` | boolean |  |  |
| `urbanpiperPrinted` | boolean |  |  |
| `ownerId` | ref |  | `res.users` |
| `courseIds` | list |  | `restaurant.order.course` |
| `lines` | list |  | `pos.order.line` |
| `paymentIds` | list |  | `pos.payment` |
| `pickingIds` | list |  | `stock.picking` |
| `prepOrderIds` | list |  | `pos.prep.order` |
| `reversedMoveIds` | list |  | `account.move` |
| `stockReferenceIds` | refs |  | `stock.reference` |
| `accountMove` (read-only) | ref |  | `account.move` |
| `amountDifference` (read-only) | money |  |  |
| `currencyRate` (read-only) | decimal |  |  |
| `deliveryProviderId` (read-only) | ref |  | `pos.delivery.provider` |
| `deliveryStatus` (read-only) | enum |  | placed, acknowledged, food_ready, dispatched, completed, cancelled |
| `nbPrint` (read-only) | integer |  |  |
| `planningSlotId` (read-only) | ref |  | `planning.slot` |
| `saleJournal` (read-only) | ref |  | `account.journal` |

_Showing 45 of 49 stored fields; the rest are computed or technical._

**ERPNext `POS Invoice`** (submittable: draft → submitted → cancelled): `naming_series`* (select), `is_pos`* (check), `company`* (link→Company), `posting_date`* (date), `currency`* (link→Currency), `conversion_rate`* (float), `selling_price_list`* (link→Price List), `price_list_currency`* (link→Currency), `plc_conversion_rate`* (float), `items`* (table→POS Invoice Item), `base_net_total`* (currency), `base_grand_total`* (currency), `grand_total`* (currency), `debit_to`* (link→Account), `customer` (link→Customer), `customer_name` (data), `tax_id` (data), `pos_profile` (link→POS Profile), `is_return` (check), `posting_time` (time), `set_posting_time` (check), `due_date` (date), `amended_from` (link→POS Invoice), `return_against` (link→POS Invoice), `update_billed_amount_in_sales_order` (check), `project` (link→Project), `cost_center` (link→Cost Center), `po_no` (data) … 90 more
(`*` = required.)


## `/api/v1/pos-payments`: POS payment

- ERP: `pos.payment` · ERPNext: none (not in ERPNext core)
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `amount` | money | yes |  |
| `paymentMethodId` | ref | yes | `pos.payment.method` |
| `posOrderId` | ref | yes | `pos.order` |
| `accountMoveId` | ref |  | `account.move` |
| `amountCurrency` | money |  |  |
| `cardBrand` | text |  |  |
| `cardNo` | text |  |  |
| `cardType` | text |  |  |
| `cardholderName` | text |  |  |
| `currencyRate` | decimal |  |  |
| `foreignCurrencyId` | ref |  | `res.currency` |
| `paymentMethodAuthcode` | text |  |  |
| `paymentMethodIssuerBank` | text |  |  |
| `paymentMethodPaymentMode` | text |  |  |
| `paymentRefNo` | text |  |  |
| `paymentStatus` | text |  |  |
| `ticket` | text |  |  |
| `transactionId` | text |  |  |
| `employeeId` (read-only) | ref |  | `hr.employee` |
| `name` (read-only) | text |  |  |
| `onlineAccountPaymentId` (read-only) | ref |  | `account.payment` |
| `sessionId` (read-only) | ref |  | `pos.session` |


## `/api/v1/pos-payment-methods`: POS payment method

- ERP: `pos.payment.method` · ERPNext: `Mode of Payment`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `paymentMethodType` | enum | yes | none, terminal, external_qr, cash_machine, bank_qr_code |
| `type` | enum | yes | cash, bank, pay_later, online, resource |
| `active` | boolean |  |  |
| `journalId` | ref |  | `account.journal` |
| `outstandingAccountId` | ref |  | `account.account` |
| `paymentProvider` | enum |  |  |
| `qrCodeMethod` | enum |  | sct_qr |
| `receivableAccountId` | ref |  | `account.account` |
| `configIds` | refs |  | `pos.config` |
| `onlinePaymentProviderIds` | refs |  | `payment.provider` |
| `accountBankStatementId` (read-only) | ref |  | `account.bank.statement` |
| `deliveryProviderId` (read-only) | ref |  | `pos.delivery.provider` |

**ERPNext `Mode of Payment`**: `mode_of_payment`* (data), `type` (select), `accounts` (table→Mode of Payment Account), `enabled` (check)
(`*` = required.)


## `/api/v1/pos-categories`: POS category

- ERP: `pos.category` · ERPNext: `POS Item Group`
- Meloo today: app partly built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `courseId` | ref |  | `pos.course` |
| `hourAfter` | decimal |  |  |
| `hourUntil` | decimal |  |  |
| `parentId` | ref |  | `pos.category` |
| `childIds` | list |  | `pos.category` |
| `posConfigIds` | refs |  | `pos.config` |
| `completeName` (read-only) | text |  |  |

**ERPNext `POS Item Group`**: `item_group`* (link→Item Group)
(`*` = required.)


## `/api/v1/floors`: Floor plan

- ERP: `restaurant.floor` · ERPNext: none (not in ERPNext core)
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `posConfigIds` | refs |  | `pos.config` |
| `tableIds` | list |  | `restaurant.table` |


## `/api/v1/presets`: Order preset

- ERP: `pos.preset` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `serviceAt` | enum | yes | counter, table, delivery |
| `availableInSelf` | boolean |  |  |
| `deliveryDistanceUnit` | enum |  | km, mi |
| `deliveryFromCity` | text |  |  |
| `deliveryFromCountryId` | ref |  | `res.country` |
| `deliveryFromLatitude` | decimal |  |  |
| `deliveryFromLongitude` | decimal |  |  |
| `deliveryFromStateId` | ref |  | `res.country.state` |
| `deliveryFromStreet` | text |  |  |
| `deliveryFromZip` | text |  |  |
| `deliveryMaxDistanceKm` | decimal |  |  |
| `deliveryProductId` | ref |  | `product.product` |
| `deliveryProductPrice` | decimal |  |  |
| `fiscalPositionId` | ref |  | `account.fiscal.position` |
| `freeDeliveryMinAmount` | decimal |  |  |
| `intervalTime` | integer |  |  |
| `mailTemplateId` | ref |  | `mail.template` |
| `pricelistId` | ref |  | `product.pricelist` |
| `resourceCalendarId` | ref |  | `resource.calendar` |
| `serviceFee` | boolean |  |  |
| `serviceFeeAmount` | decimal |  |  |
| `serviceFeeBasedOn` | enum |  | pre_discount, post_discount |
| `serviceFeeProductId` | ref |  | `product.product` |
| `serviceFeeType` | enum |  | fixed, percent |
| `slotsPerInterval` | integer |  |  |


## `/api/v1/courses`: Course

- ERP: `pos.course` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `categoryIds` | list |  | `pos.category` |


## `/api/v1/preparation-displays`: Preparation display

- ERP: `pos.prep.display` · ERPNext: none (not in ERPNext core)
- Meloo today: app partly built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `autoClear` | boolean |  |  |
| `autoPrintStageId` | ref |  | `pos.prep.stage` |
| `clearTimeInterval` | integer |  |  |
| `categoryIds` | refs |  | `pos.category` |
| `posConfigIds` | refs |  | `pos.config` |
| `printerIds` | refs |  | `pos.printer` |
| `stageIds` | refs |  | `pos.prep.stage` |


## `/api/v1/printers`: Printer

- ERP: `pos.printer` · ERPNext: none (not in ERPNext core)
- Meloo today: app partly built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `paperSize` | enum | yes | 80, 58, label, tm_u22_76, tm_u22_70, tm_u22_58, tm_u33_76, tm_u33_70… |
| `printerIp` | text |  |  |
| `printerType` | enum |  | epson_epos |
| `timeout` | integer |  |  |
| `useType` | enum |  | preparation, receipt |
| `posConfigIds` | refs |  | `pos.config` |
| `productCategoriesIds` | refs |  | `pos.category` |


## `/api/v1/cash-denominations`: Coin or bill

- ERP: `pos.bill` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `value` | decimal | yes |  |
| `posConfigIds` | refs |  | `pos.config` |

