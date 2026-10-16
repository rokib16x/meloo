# API: Accounting

Ledger, invoices, payments, bank, taxes, assets, reports.

Conventions (paths, filters, paging, errors, actions, webhooks) are in [../12-api-spec.md](../12-api-spec.md). Every resource below lists the **ERP model** and **ERPNext document type** it corresponds to, the **fields** to expose (our camelCase name, type, required, what it points to), the **actions** that change state, and whether **Meloo has the app and the API today**. Field lists come from the live demo and the ERPNext source and are the starting point for each resource's schema; trim and rename in the module's own service, never copy their wording.

## `/api/v1/accounts`: Account

- ERP: `account.account` · ERPNext: `Account`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `accountType` | enum | yes | asset_receivable, asset_cash, asset_current, asset_non_current, asset_prepayments, asset_fixed, liability_payable, liability_credit_card… |
| `name` | text | yes |  |
| `accountStockExpenseId` | ref |  | `account.account` |
| `accountStockVariationId` | ref |  | `account.account` |
| `active` | boolean |  |  |
| `assetDepreciationAccountId` | ref |  | `account.account` |
| `assetExpenseAccountId` | ref |  | `account.account` |
| `codeStore` | text |  |  |
| `deferredAccountId` | ref |  | `account.account` |
| `depreciationModelId` | ref |  | `account.depreciation.model` |
| `description` | text |  |  |
| `fiscalCategoryId` | ref |  | `account.fiscal.category` |
| `nonTrade` | boolean |  |  |
| `note` | text |  |  |
| `parentId` | ref |  | `account.account` |
| `reconcile` | boolean |  |  |
| `accountStatus` | list |  | `account.audit.account.status` |
| `budgetItemIds` | list |  | `account.report.budget.item` |
| `codeMappingIds` | list |  | `account.code.mapping` |
| `excludeProvisionCurrencyIds` | refs |  | `res.currency` |
| `ledgerDepreciationModelIds` | refs |  | `account.depreciation.model` |
| `rateIds` | list |  | `account.account.fiscal.rate` |
| `tagIds` | refs |  | `account.account.tag` |
| `taxIds` | refs |  | `account.tax` |

**ERPNext `Account`**: `account_name`* (data), `company`* (link→Company), `parent_account`* (link→Account), `account_number` (data), `is_group` (check), `root_type` (select), `report_type` (select), `account_currency` (link→Currency), `account_type` (select), `tax_rate` (float), `freeze_account` (select), `balance_must_be` (select), `include_in_gross` (check), `disabled` (check), `account_category` (link→Account Category)
(`*` = required.)


## `/api/v1/account-groups`: Account group

- ERP: `account.group` · ERPNext: `Account`
- Meloo today: app not built; API planned


_ERP model not exposed in the demo user's menus; design from ERPNext below and the app's own needs._

**ERPNext `Account`**: `account_name`* (data), `company`* (link→Company), `parent_account`* (link→Account), `account_number` (data), `is_group` (check), `root_type` (select), `report_type` (select), `account_currency` (link→Currency), `account_type` (select), `tax_rate` (float), `freeze_account` (select), `balance_must_be` (select), `include_in_gross` (check), `disabled` (check), `account_category` (link→Account Category)
(`*` = required.)


## `/api/v1/journals`: Journal

- ERP: `account.journal` · ERPNext: `Mode of Payment`, `Account`
- Meloo today: app partly built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `code` | text | yes |  |
| `invoiceReferenceModel` | enum | yes | erp, euro, number |
| `invoiceReferenceType` | enum | yes | partner, invoice |
| `nachaEntryClassCode` | enum | yes | CCD, PPD |
| `name` | text | yes |  |
| `type` | enum | yes | sale, purchase, cash, bank, credit, general |
| `accountOnlineAccountId` | ref |  | `account.online.account` |
| `active` | boolean |  |  |
| `bankAccountId` | ref |  | `res.partner.bank` |
| `bankCheckPrintingLayout` | enum |  | l10n_us_check_printing.action_print_check_top, l10n_us_check_printing.action_print_check_middle, l10n_us_check_printing.action_print_check_bottom, l10n_us_check_printing.action_print_blank_check_top, l10n_us_check_printing.action_print_blank_check_middle, l10n_us_check_printing.action_print_blank_check_bottom |
| `bankStatementsSource` | enum |  | undefined, file_import, online_sync |
| `checkManualSequencing` | boolean |  |  |
| `defaultAccountId` | ref |  | `account.account` |
| `disableDashboardGraph` | boolean |  |  |
| `incomingEinvoiceNotificationEmail` | text |  |  |
| `invoiceTemplatePdfReportId` | ref |  | `ir.actions.report` |
| `journalGroupId` | ref |  | `account.journal.group` |
| `lossAccountId` | ref |  | `account.account` |
| `nachaCompanyIdentification` | text |  |  |
| `nachaDestination` | text |  |  |
| `nachaDiscretionaryData` | text |  |  |
| `nachaImmediateDestination` | text |  |  |
| `nachaImmediateOrigin` | text |  |  |
| `nachaIsBalanced` | boolean |  |  |
| `nachaOriginationDfiIdentification` | text |  |  |
| `nonDeductibleAccountId` | ref |  | `account.account` |
| `paymentSequence` | boolean |  |  |
| `profitAccountId` | ref |  | `account.account` |
| `refundSequence` | boolean |  |  |
| `suspenseAccountId` | ref |  | `account.account` |
| `inboundPaymentMethodLineIds` | list |  | `account.payment.method.line` |
| `outboundPaymentMethodLineIds` | list |  | `account.payment.method.line` |
| `posPaymentMethodIds` | list |  | `pos.payment.method` |
| `accountOnlineLinkId` (read-only) | ref |  | `account.online.link` |
| `checkSequenceId` (read-only) | ref |  | `ir.sequence` |

**ERPNext `Mode of Payment`**: `mode_of_payment`* (data), `type` (select), `accounts` (table→Mode of Payment Account), `enabled` (check)
(`*` = required.)

**ERPNext `Account`**: `account_name`* (data), `company`* (link→Company), `parent_account`* (link→Account), `account_number` (data), `is_group` (check), `root_type` (select), `report_type` (select), `account_currency` (link→Currency), `account_type` (select), `tax_rate` (float), `freeze_account` (select), `balance_must_be` (select), `include_in_gross` (check), `disabled` (check), `account_category` (link→Account Category)
(`*` = required.)


## `/api/v1/journal-entries`: Journal entry, invoice, bill or credit note

- ERP: `account.move` · ERPNext: `Journal Entry`, `Sales Invoice`, `Purchase Invoice`
- Meloo today: app built; API planned

- States (`state`): draft → posted → cancel

- Actions: `POST /api/v1/journal-entries/{id}/post`, `POST /api/v1/journal-entries/{id}/reverse`, `POST /api/v1/journal-entries/{id}/cancel`, `POST /api/v1/journal-entries/{id}/reset-to-draft`, `POST /api/v1/journal-entries/{id}/send`, `POST /api/v1/journal-entries/{id}/register-payment`, `POST /api/v1/journal-entries/{id}/credit-note`, `POST /api/v1/journal-entries/{id}/lock`, `POST /api/v1/journal-entries/{id}/digitize`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `autoPost` | enum | yes | no, at_date, monthly, quarterly, yearly |
| `date` | date | yes |  |
| `journalId` | ref | yes | `account.journal` |
| `moveType` | enum | yes | entry, out_invoice, out_refund, in_invoice, in_refund, out_receipt, in_receipt |
| `reviewState` | enum | yes | no_review, todo, reviewed, supervised, anomaly |
| `state` (read-only) | enum | yes | draft, posted, cancel |
| `alwaysTaxExigible` | boolean |  |  |
| `assetDepreciationBeginningDate` | date |  |  |
| `assetNumberDays` | integer |  |  |
| `assetValueChange` | boolean |  |  |
| `assetVariantId` | ref |  | `account.asset.variant` |
| `autoPostUntil` | date |  |  |
| `closingDatetime` | datetime |  |  |
| `closingReturnId` | ref |  | `account.return` |
| `deliveryDate` | date |  |  |
| `depreciationValue` | money |  |  |
| `documentTaxMode` | enum |  | tax_excluded, tax_included |
| `fiscalPositionId` | ref |  | `account.fiscal.position` |
| `importSourceAttachmentId` | ref |  | `ir.attachment` |
| `incotermLocation` | text |  |  |
| `inventoryClosing` | boolean |  |  |
| `invoiceCashRoundingId` | ref |  | `account.cash.rounding` |
| `invoiceCurrencyRate` | decimal |  |  |
| `invoiceDate` | date |  |  |
| `dueDate` | date |  |  |
| `invoiceIncotermId` | ref |  | `account.incoterms` |
| `paymentTermId` | ref |  | `account.payment.term` |
| `invoiceSourceEmail` | text |  |  |
| `invoiceUserId` | ref |  | `res.users` |
| `madeSequenceGap` | boolean |  |  |
| `name` | text |  |  |
| `narration` | html |  |  |
| `originPaymentId` | ref |  | `account.payment` |
| `partnerBankId` | ref |  | `res.partner.bank` |
| `contactId` | ref |  | `res.partner` |
| `deliveryContactId` | ref |  | `res.partner` |
| `paymentReference` | text |  |  |
| `paymentStateBeforeSwitch` | text |  |  |
| `posSessionCorrectionId` | ref |  | `pos.session` |
| `posSessionRefundsId` | ref |  | `pos.session` |
| `posSessionSalesId` | ref |  | `pos.session` |
| `postedBefore` | boolean |  |  |
| `preferredPaymentMethodLineId` | ref |  | `account.payment.method.line` |
| `qrCodeMethod` | enum |  | sct_qr |
| `reference` | text |  |  |

_Showing 45 of 95 stored fields; the rest are computed or technical._

**Nested `lines` (account.move.line)**

| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `displayType` | enum | yes | product, cogs, tax, discount, rounding, payment_term |
| `moveId` | ref | yes | `account.move` |
| `accountId` | ref |  | `account.account` |
| `amountCurrency` | money |  |  |
| `balance` | money |  |  |
| `cogsOriginId` | ref |  | `account.move.line` |
| `collapseComposition` | boolean |  |  |
| `collapsePrices` | boolean |  |  |
| `credit` | money |  |  |
| `dateMaturity` | date |  |  |
| `debit` | money |  |  |
| `deductiblePercentage` | decimal |  |  |
| `deferredEndDate` | date |  |  |
| `deferredStartDate` | date |  |  |
| `depreciationModelId` | ref |  | `account.depreciation.model` |
| `discount` | decimal |  |  |
| `discountAmountCurrency` | money |  |  |
| `discountBalance` | money |  |  |
| `employeeBankAccountId` | ref |  | `res.partner.bank` |
| `expenseId` | ref |  | `hr.expense` |
| `followupLineId` | ref |  | `account_followup.followup.line` |
| `groupTaxId` | ref |  | `account.tax` |

**ERPNext `Journal Entry`** (submittable: draft → submitted → cancelled): `voucher_type`* (select), `naming_series`* (select), `posting_date`* (date), `company`* (link→Company), `accounts`* (table→Journal Entry Account), `finance_book` (link→Finance Book), `cheque_no` (data), `cheque_date` (date), `total_debit` (currency), `total_credit` (currency), `difference` (currency), `multi_currency` (check), `clearance_date` (date), `remark` (small text), `inter_company_journal_entry_reference` (link→Journal Entry), `bill_no` (data), `bill_date` (date), `due_date` (date), `write_off_based_on` (select), `write_off_amount` (currency), `pay_to_recd_from` (data), `letter_head` (link→Letter Head), `select_print_heading` (link→Print Heading), `mode_of_payment` (link→Mode of Payment), `payment_order` (link→Payment Order), `is_opening` (select), `stock_entry` (link→Stock Entry), `auto_repeat` (link→Auto Repeat) … 15 more
(`*` = required.)

**ERPNext `Sales Invoice`** (submittable: draft → submitted → cancelled): `naming_series`* (select), `customer`* (link→Customer), `company`* (link→Company), `posting_date`* (date), `currency`* (link→Currency), `conversion_rate`* (float), `selling_price_list`* (link→Price List), `price_list_currency`* (link→Currency), `plc_conversion_rate`* (float), `items`* (table→Sales Invoice Item), `base_net_total`* (currency), `base_grand_total`* (currency), `grand_total`* (currency), `debit_to`* (link→Account), `customer_name` (small text), `tax_id` (data), `project` (link→Project), `is_pos` (check), `pos_profile` (link→POS Profile), `is_return` (check), `cost_center` (link→Cost Center), `posting_time` (time), `set_posting_time` (check), `due_date` (date), `amended_from` (link→Sales Invoice), `return_against` (link→Sales Invoice), `update_billed_amount_in_sales_order` (check), `po_no` (data) … 117 more
(`*` = required.)


## `/api/v1/journal-items`: Journal item

- ERP: `account.move.line` · ERPNext: `GL Entry`
- Meloo today: app built; API planned

- Actions: `POST /api/v1/journal-items/{id}/reconcile`, `POST /api/v1/journal-items/{id}/unreconcile`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `displayType` | enum | yes | product, cogs, tax, discount, rounding, payment_term, line_section, line_subsection… |
| `moveId` (read-only) | ref | yes | `account.move` |
| `accountId` | ref |  | `account.account` |
| `amountCurrency` | money |  |  |
| `balance` | money |  |  |
| `cogsOriginId` | ref |  | `account.move.line` |
| `collapseComposition` | boolean |  |  |
| `collapsePrices` | boolean |  |  |
| `credit` | money |  |  |
| `dateMaturity` | date |  |  |
| `debit` | money |  |  |
| `deductiblePercentage` | decimal |  |  |
| `deferredEndDate` | date |  |  |
| `deferredStartDate` | date |  |  |
| `depreciationModelId` | ref |  | `account.depreciation.model` |
| `discount` | decimal |  |  |
| `discountAmountCurrency` | money |  |  |
| `discountBalance` | money |  |  |
| `employeeBankAccountId` | ref |  | `res.partner.bank` |
| `expenseId` | ref |  | `hr.expense` |
| `followupLineId` | ref |  | `account_followup.followup.line` |
| `groupTaxId` | ref |  | `account.tax` |
| `matchingNumber` | text |  |  |
| `name` | text |  |  |
| `noFollowup` | boolean |  |  |
| `contactId` | ref |  | `res.partner` |
| `posOrderLineId` | ref |  | `pos.order.line` |
| `unitPrice` | decimal |  |  |
| `productId` | ref |  | `product.product` |
| `unitId` | ref |  | `uom.uom` |
| `purchaseLineId` | ref |  | `purchase.order.line` |
| `quantity` | decimal |  |  |
| `stockMoveId` | ref |  | `stock.move` |
| `subscriptionId` | ref |  | `sale.order` |
| `analyticLineIds` | list |  | `account.analytic.line` |
| `assetIds` | refs |  | `account.asset` |
| `paymentLinesIds` | refs |  | `account.payment` |
| `taxIds` | refs |  | `account.tax` |
| `taxTagIds` | refs |  | `account.account.tag` |
| `amountResidual` (read-only) | money |  |  |
| `amountResidualCurrency` (read-only) | money |  |  |
| `date` (read-only) | date |  |  |
| `discountDate` (read-only) | date |  |  |
| `fullReconcileId` (read-only) | ref |  | `account.full.reconcile` |
| `invoiceDate` (read-only) | date |  |  |

_Showing 45 of 59 stored fields; the rest are computed or technical._

**ERPNext `GL Entry`** (submittable: draft → submitted → cancelled): `posting_date` (date), `transaction_date` (date), `account` (link→Account), `party_type` (link→DocType), `party` (dynamic link), `cost_center` (link→Cost Center), `debit` (currency), `credit` (currency), `account_currency` (link→Currency), `debit_in_account_currency` (currency), `credit_in_account_currency` (currency), `against` (text), `against_voucher_type` (link→DocType), `against_voucher` (dynamic link), `voucher_type` (link→DocType), `voucher_no` (dynamic link), `voucher_detail_no` (data), `project` (link→Project), `remarks` (text), `is_opening` (select), `is_advance` (select), `fiscal_year` (link→Fiscal Year), `company` (link→Company), `finance_book` (link→Finance Book), `due_date` (date), `is_cancelled` (check), `transaction_currency` (link→Currency), `transaction_exchange_rate` (float) … 6 more
(`*` = required.)


## `/api/v1/payments`: Payment

- ERP: `account.payment` · ERPNext: `Payment Entry`
- Meloo today: app built; API planned

- States (`state`): draft → paid → reconciled → canceled → rejected

- Actions: `POST /api/v1/payments/{id}/confirm`, `POST /api/v1/payments/{id}/reject`, `POST /api/v1/payments/{id}/reset-to-draft`, `POST /api/v1/payments/{id}/refund`, `POST /api/v1/payments/{id}/print-check`, `POST /api/v1/payments/{id}/void-check`, `POST /api/v1/payments/{id}/mark-sent`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `date` | date | yes |  |
| `journalId` | ref | yes | `account.journal` |
| `partnerType` | enum | yes | customer, supplier |
| `paymentType` | enum | yes | outbound, inbound |
| `state` | enum | yes | draft, paid, reconciled, canceled, rejected |
| `amount` | money |  |  |
| `batchPaymentId` | ref |  | `account.batch.payment` |
| `destinationAccountId` | ref |  | `account.account` |
| `forceOutstandingAccountId` | ref |  | `account.account` |
| `memo` | text |  |  |
| `moveId` | ref |  | `account.move` |
| `pairedInternalTransferPaymentId` | ref |  | `account.payment` |
| `partnerBankId` | ref |  | `res.partner.bank` |
| `contactId` | ref |  | `res.partner` |
| `paymentMethodLineId` | ref |  | `account.payment.method.line` |
| `paymentReference` | text |  |  |
| `paymentTokenId` | ref |  | `payment.token` |
| `posPaymentMethodId` | ref |  | `pos.payment.method` |
| `posSessionId` | ref |  | `pos.session` |
| `returnPartnerBankId` | ref |  | `res.partner.bank` |
| `attachmentIds` | list |  | `ir.attachment` |
| `invoiceIds` | refs |  | `account.move` |
| `amountCompanyCurrencySigned` (read-only) | money |  |  |
| `checkNumber` (read-only) | text |  |  |
| `commercialPartnerId` (read-only) | ref |  | `res.partner` |
| `name` (read-only) | text |  |  |
| `outstandingAccountId` (read-only) | ref |  | `account.account` |
| `paymentMethodId` (read-only) | ref |  | `account.payment.method` |
| `paymentTransactionId` (read-only) | ref |  | `payment.transaction` |
| `posOrderId` (read-only) | ref |  | `pos.order` |
| `sourcePaymentId` (read-only) | ref |  | `account.payment` |

**ERPNext `Payment Entry`** (submittable: draft → submitted → cancelled): `naming_series`* (select), `payment_type`* (select), `posting_date`* (date), `company`* (link→Company), `paid_from`* (link→Account), `paid_from_account_currency`* (link→Currency), `paid_to`* (link→Account), `paid_to_account_currency`* (link→Currency), `paid_amount`* (currency), `source_exchange_rate`* (float), `base_paid_amount`* (currency), `received_amount`* (currency), `target_exchange_rate`* (float), `base_received_amount`* (currency), `cost_center` (link→Cost Center), `mode_of_payment` (link→Mode of Payment), `party_type` (link→DocType), `party` (dynamic link), `party_name` (data), `contact_person` (link→Contact), `contact_email` (data), `references` (table→Payment Entry Reference), `total_allocated_amount` (currency), `base_total_allocated_amount` (currency), `unallocated_amount` (currency), `difference_amount` (currency), `deductions` (table→Payment Entry Deduction), `reference_no` (data) … 30 more
(`*` = required.)


## `/api/v1/batch-payments`: Batch payment

- ERP: `account.batch.payment` · ERPNext: `Payment Order`
- Meloo today: app built; API planned

- States (`state`): draft → sent → reconciled

- Actions: `POST /api/v1/batch-payments/{id}/validate`, `POST /api/v1/batch-payments/{id}/generate-file`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `batchType` | enum | yes | inbound, outbound |
| `date` | date | yes |  |
| `name` | text | yes |  |
| `paymentIds` | list | yes | `account.payment` |
| `exportFileAttachmentId` | ref |  | `ir.attachment` |
| `exportFilename` | text |  |  |
| `journalId` | ref |  | `account.journal` |
| `paymentMethodId` | ref |  | `account.payment.method` |
| `amount` (read-only) | money |  |  |
| `amountResidual` (read-only) | money |  |  |
| `amountResidualCurrency` (read-only) | money |  |  |
| `exportFileCreateDate` (read-only) | date |  |  |
| `state` (read-only) | enum |  | draft, sent, reconciled |

**ERPNext `Payment Order`** (submittable: draft → submitted → cancelled): `naming_series`* (select), `company`* (link→Company), `references`* (table→Payment Order Reference), `payment_order_type`* (select), `company_bank_account`* (link→Bank Account), `party` (link→Supplier), `posting_date` (date), `amended_from` (link→Payment Order), `company_bank` (link→Bank), `account` (data)
(`*` = required.)


## `/api/v1/payment-methods`: Payment method

- ERP: `account.payment.method.line` · ERPNext: `Mode of Payment`
- Meloo today: app partly built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `paymentMethodId` | ref | yes | `account.payment.method` |
| `journalId` | ref |  | `account.journal` |
| `name` | text |  |  |
| `paymentAccountId` | ref |  | `account.account` |
| `paymentProviderId` | ref |  | `payment.provider` |

**ERPNext `Mode of Payment`**: `mode_of_payment`* (data), `type` (select), `accounts` (table→Mode of Payment Account), `enabled` (check)
(`*` = required.)


## `/api/v1/bank-statement-lines`: Bank statement line

- ERP: `account.bank.statement.line` · ERPNext: `Bank Transaction`
- Meloo today: app built; API planned

- Actions: `POST /api/v1/bank-statement-lines/{id}/match`, `POST /api/v1/bank-statement-lines/{id}/write-off`, `POST /api/v1/bank-statement-lines/{id}/reconcile`, `POST /api/v1/bank-statement-lines/{id}/unreconcile`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `journalId` | ref | yes | `account.journal` |
| `moveId` (read-only) | ref | yes | `account.move` |
| `accountNumber` | text |  |  |
| `amount` | money |  |  |
| `amountCurrency` | money |  |  |
| `cronLastCheck` | datetime |  |  |
| `employeeId` | ref |  | `hr.employee` |
| `foreignCurrencyId` | ref |  | `res.currency` |
| `contactId` | ref |  | `res.partner` |
| `partnerName` | text |  |  |
| `paymentRef` | text |  |  |
| `posSessionId` | ref |  | `pos.session` |
| `reconcileModelId` | ref |  | `account.reconcile.model` |
| `statementId` | ref |  | `account.bank.statement` |
| `transactionType` | text |  |  |
| `transactionUuid` | text |  |  |
| `paymentIds` | refs |  | `account.payment` |
| `amountResidual` (read-only) | decimal |  |  |
| `onlineAccountId` (read-only) | ref |  | `account.online.account` |

**ERPNext `Bank Transaction`** (submittable: draft → submitted → cancelled): `naming_series`* (select), `date` (date), `status` (select), `bank_account` (link→Bank Account), `company` (link→Company), `currency` (link→Currency), `description` (small text), `reference_number` (small text), `transaction_id` (data), `payment_entries` (table→Bank Transaction Payments), `allocated_amount` (currency), `amended_from` (link→Bank Transaction), `unallocated_amount` (currency), `party_type` (link→DocType), `party` (dynamic link), `deposit` (currency), `withdrawal` (currency), `transaction_type` (data), `bank_party_name` (data), `bank_party_iban` (data), `bank_party_account_number` (data), `included_fee` (currency), `excluded_fee` (currency), `is_rule_evaluated` (check), `matched_transaction_rule` (link→Bank Transaction Rule)
(`*` = required.)


## `/api/v1/reconcile-models`: Reconciliation model

- ERP: `account.reconcile.model` · ERPNext: `Bank Transaction Rule`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/reconcile-models/{id}/automate`, `POST /api/v1/reconcile-models/{id}/set-manual`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `matchingOrder` | enum | yes | new_first, old_first |
| `name` | text | yes |  |
| `paymentTolerance` | decimal | yes |  |
| `paymentToleranceType` | enum | yes | amount, percentage |
| `trigger` | enum | yes | manual, auto_reconcile |
| `active` | boolean |  |  |
| `createdAutomatically` | boolean |  |  |
| `matchAmount` | enum |  | lower, greater, between |
| `matchAmountMax` | decimal |  |  |
| `matchAmountMin` | decimal |  |  |
| `matchLabel` | enum |  | contains, not_contains, match_regex |
| `matchLabelParam` | text |  |  |
| `nextActivityTypeId` | ref |  | `mail.activity.type` |
| `ruleType` | enum |  | matching_rule, reco_model |
| `lineIds` | list |  | `account.reconcile.model.line` |
| `matchJournalIds` | refs |  | `account.journal` |
| `matchPartnerIds` | refs |  | `res.partner` |
| `mappedPartnerId` (read-only) | ref |  | `res.partner` |

**ERPNext `Bank Transaction Rule`**: `rule_name`* (data), `transaction_type`* (select), `description_rules`* (table→Bank Transaction Rule Description Conditions), `classify_as`* (select), `priority`* (int), `company`* (link→Company), `min_amount` (currency), `max_amount` (currency), `rule_description` (small text), `account` (link→Account), `party_type` (link→DocType), `party` (dynamic link), `bank_entry_type` (select), `accounts` (table→Bank Transaction Rule Accounts)
(`*` = required.)


## `/api/v1/taxes`: Tax

- ERP: `account.tax` · ERPNext: `Sales Taxes and Charges Template`, `Purchase Taxes and Charges Template`, `Item Tax Template`, `Tax Withholding Category`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `amount` | decimal | yes |  |
| `amountType` | enum | yes | group, fixed, percent, division |
| `countryId` | ref | yes | `res.country` |
| `name` | text | yes |  |
| `taxGroupId` | ref | yes | `account.tax.group` |
| `typeTaxUse` | enum | yes | sale, purchase, none |
| `active` | boolean |  |  |
| `analytic` | boolean |  |  |
| `cashBasisTransitionAccountId` | ref |  | `account.account` |
| `description` | html |  |  |
| `includeBaseAmount` | boolean |  |  |
| `invoiceLabel` | text |  |  |
| `invoiceLegalNotes` | html |  |  |
| `l10nUsCityId` | ref |  | `res.city` |
| `l10nUsCountyId` | ref |  | `l10n_us.res.county` |
| `l10nUsExemptParentTaxId` | ref |  | `account.tax` |
| `l10nUsJurisdictionType` | enum |  | state, county, city, special |
| `l10nUsNontaxableParentTaxId` | ref |  | `account.tax` |
| `l10nUsStateId` | ref |  | `res.country.state` |
| `priceIncludeOverride` | enum |  | tax_included, tax_excluded |
| `taxExigibility` | enum |  | on_invoice, on_payment |
| `taxScope` | enum |  | service, consu |
| `ublCiiTaxCategoryCode` | enum |  | AE, E, S, Z, G, O, K, L… |
| `ublCiiTaxExemptionReason` | text |  |  |
| `ublCiiTaxExemptionReasonCode` | enum |  | VATEX-EU-79-C, VATEX-EU-132, VATEX-EU-132-1A, VATEX-EU-132-1B, VATEX-EU-132-1C, VATEX-EU-132-1D, VATEX-EU-132-1E, VATEX-EU-132-1F… |
| `childrenTaxIds` | refs |  | `account.tax` |
| `fiscalPositionIds` | refs |  | `account.fiscal.position` |
| `invoiceRepartitionLineIds` | list |  | `account.tax.repartition.line` |
| `l10nUsExemptTaxIds` | list |  | `account.tax` |
| `l10nUsNontaxableTaxIds` | list |  | `account.tax` |
| `originalTaxIds` | refs |  | `account.tax` |
| `refundRepartitionLineIds` | list |  | `account.tax.repartition.line` |
| `repartitionLineIds` | list |  | `account.tax.repartition.line` |

**ERPNext `Sales Taxes and Charges Template`**: `title`* (data), `company`* (link→Company), `is_default` (check), `disabled` (check), `taxes` (table→Sales Taxes and Charges), `tax_category` (link→Tax Category)
(`*` = required.)

**ERPNext `Purchase Taxes and Charges Template`**: `title`* (data), `company`* (link→Company), `is_default` (check), `disabled` (check), `taxes` (table→Purchase Taxes and Charges), `tax_category` (link→Tax Category)
(`*` = required.)


## `/api/v1/fiscal-positions`: Fiscal position

- ERP: `account.fiscal.position` · ERPNext: `Tax Rule`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `autoApply` | boolean |  |  |
| `countryGroupId` | ref |  | `res.country.group` |
| `countryId` | ref |  | `res.country` |
| `foreignVat` | text |  |  |
| `note` | html |  |  |
| `vatRequired` | boolean |  |  |
| `zipFrom` | text |  |  |
| `zipTo` | text |  |  |
| `accountIds` | list |  | `account.fiscal.position.account` |
| `stateIds` | refs |  | `res.country.state` |
| `taxIds` | refs |  | `account.tax` |

**ERPNext `Tax Rule`**: `tax_type` (select), `use_for_shopping_cart` (check), `sales_tax_template` (link→Sales Taxes and Charges Template), `purchase_tax_template` (link→Purchase Taxes and Charges Template), `customer` (link→Customer), `supplier` (link→Supplier), `item` (link→Item), `billing_city` (data), `billing_county` (data), `billing_state` (data), `billing_zipcode` (data), `billing_country` (link→Country), `tax_category` (link→Tax Category), `customer_group` (link→Customer Group), `supplier_group` (link→Supplier Group), `item_group` (link→Item Group), `shipping_city` (data), `shipping_county` (data), `shipping_state` (data), `shipping_zipcode` (data), `shipping_country` (link→Country), `from_date` (date), `to_date` (date), `priority` (int), `company` (link→Company)
(`*` = required.)


## `/api/v1/payment-terms`: Payment term

- ERP: `account.payment.term` · ERPNext: `Payment Term`, `Payment Terms Template`
- Meloo today: app partly built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `discountDays` | integer |  |  |
| `discountPercentage` | decimal |  |  |
| `earlyDiscount` | boolean |  |  |
| `earlyPayDiscountComputation` | enum |  | included, excluded, mixed |
| `note` | html |  |  |
| `lineIds` | list |  | `account.payment.term.line` |

**ERPNext `Payment Term`**: `payment_term_name` (data), `invoice_portion` (float), `mode_of_payment` (link→Mode of Payment), `due_date_based_on` (select), `credit_days` (int), `credit_months` (int), `description` (small text), `discount_type` (select), `discount` (float), `discount_validity_based_on` (select), `discount_validity` (int)
(`*` = required.)

**ERPNext `Payment Terms Template`**: `terms`* (table→Payment Terms Template Detail), `template_name` (data), `allocate_payment_based_on_payment_terms` (check)
(`*` = required.)


## `/api/v1/cash-rounding`: Cash rounding

- ERP: `account.cash.rounding` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `rounding` | decimal | yes |  |
| `roundingMethod` | enum | yes | UP, DOWN, HALF-UP |
| `strategy` | enum | yes | biggest_tax, add_invoice_line |
| `active` | boolean |  |  |
| `lossAccountId` | ref |  | `account.account` |
| `name` | text |  |  |
| `profitAccountId` | ref |  | `account.account` |
| `partnerCategoryIds` | refs |  | `res.partner.category` |
| `paymentMethodLineIds` | refs |  | `account.payment.method.line` |


## `/api/v1/incoterms`: Incoterm

- ERP: `account.incoterms` · ERPNext: `Incoterm`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `code` | text | yes |  |
| `name` | text | yes |  |
| `active` | boolean |  |  |

**ERPNext `Incoterm`**: `code`* (data), `title`* (data), `description` (long text)
(`*` = required.)


## `/api/v1/analytic-plans`: Analytic plan

- ERP: `account.analytic.plan` · ERPNext: `Accounting Dimension`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `defaultApplicability` | enum |  | optional, mandatory, unavailable |
| `description` | text |  |  |
| `parentId` | ref |  | `account.analytic.plan` |
| `accountIds` | list |  | `account.analytic.account` |
| `applicabilityIds` | list |  | `account.analytic.applicability` |
| `childrenIds` | list |  | `account.analytic.plan` |
| `completeName` (read-only) | text |  |  |

**ERPNext `Accounting Dimension`**: `document_type`* (link→DocType), `label` (data), `dimension_defaults` (table→Accounting Dimension Detail)
(`*` = required.)


## `/api/v1/analytic-accounts`: Analytic account

- ERP: `account.analytic.account` · ERPNext: `Cost Center`, `Accounting Dimension`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `planId` | ref | yes | `account.analytic.plan` |
| `active` | boolean |  |  |
| `code` | text |  |  |
| `contactId` | ref |  | `res.partner` |
| `bomIds` | refs |  | `mrp.bom` |
| `lineIds` | list |  | `account.analytic.line` |
| `productionIds` | refs |  | `mrp.production` |
| `projectIds` | list |  | `project.project` |
| `subscriptionIds` | list |  | `sale.order` |
| `workcenterIds` | refs |  | `mrp.workcenter` |
| `rootPlanId` (read-only) | ref |  | `account.analytic.plan` |

**ERPNext `Cost Center`**: `cost_center_name`* (data), `parent_cost_center`* (link→Cost Center), `company`* (link→Company), `cost_center_number` (data), `is_group` (check), `disabled` (check)
(`*` = required.)

**ERPNext `Accounting Dimension`**: `document_type`* (link→DocType), `label` (data), `dimension_defaults` (table→Accounting Dimension Detail)
(`*` = required.)


## `/api/v1/analytic-lines`: Analytic line

- ERP: `account.analytic.line` · ERPNext: `Timesheet Detail`
- Meloo today: app built; API planned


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

**ERPNext `Timesheet Detail`**: `activity_type` (link→Activity Type), `from_time` (datetime), `expected_hours` (float), `hours` (float), `to_time` (datetime), `completed` (check), `project` (link→Project), `task` (link→Task), `billing_hours` (float), `billing_rate` (currency), `billing_amount` (currency), `costing_rate` (currency), `costing_amount` (currency), `sales_invoice` (link→Sales Invoice), `is_billable` (check), `project_name` (data), `description` (small text), `base_billing_rate` (currency), `base_billing_amount` (currency), `base_costing_rate` (currency), `base_costing_amount` (currency)
(`*` = required.)


## `/api/v1/fiscal-years`: Fiscal year

- ERP: `account.fiscal.year` · ERPNext: `Fiscal Year`
- Meloo today: app built; API planned

- Actions: `POST /api/v1/fiscal-years/{id}/close`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `dateFrom` | date | yes |  |
| `dateTo` | date | yes |  |
| `name` | text | yes |  |

**ERPNext `Fiscal Year`**: `year`* (data), `year_start_date`* (date), `year_end_date`* (date), `disabled` (check), `companies` (table→Fiscal Year Company), `is_short_year` (check)
(`*` = required.)


## `/api/v1/lock-dates`: Lock dates

- ERP: `account.change.lock.date` · ERPNext: `Accounting Period`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `exceptionAppliesTo` | enum | yes | me, everyone |
| `exceptionDuration` | enum | yes | 5min, 15min, 1h, 24h, forever |
| `exceptionReason` | text |  |  |
| `fiscalyearLockDate` | date |  |  |
| `hardLockDate` | date |  |  |
| `purchaseLockDate` | date |  |  |
| `saleLockDate` | date |  |  |
| `taxLockDate` | date |  |  |

**ERPNext `Accounting Period`**: `period_name`* (data), `start_date`* (date), `end_date`* (date), `company`* (link→Company), `closed_documents`* (table→Closed Document), `disabled` (check), `exempted_role` (link→Role)
(`*` = required.)


## `/api/v1/assets`: Asset

- ERP: `account.asset` · ERPNext: `Asset`
- Meloo today: app built; API planned

- Actions: `POST /api/v1/assets/{id}/confirm`, `POST /api/v1/assets/{id}/compute-depreciation`, `POST /api/v1/assets/{id}/pause`, `POST /api/v1/assets/{id}/resume`, `POST /api/v1/assets/{id}/modify`, `POST /api/v1/assets/{id}/sell`, `POST /api/v1/assets/{id}/dispose`, `POST /api/v1/assets/{id}/set-to-draft`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `accountAssetId` | ref |  | `account.account` |
| `acquisitionDate` | date |  |  |
| `active` | boolean |  |  |
| `assetGroupId` | ref |  | `account.asset.group` |
| `originalValue` | money |  |  |
| `derivedAssetIds` | list |  | `account.asset` |
| `originalMoveLineIds` | refs |  | `account.move.line` |
| `variantIds` | list |  | `account.asset.variant` |
| `mainVariantId` (read-only) | ref |  | `account.asset.variant` |
| `nonDeductibleTaxValue` (read-only) | money |  |  |
| `originAssetId` (read-only) | ref |  | `account.asset` |

**ERPNext `Asset`** (submittable: draft → submitted → cancelled): `asset_name`* (data), `item_code`* (link→Item), `company`* (link→Company), `location`* (link→Location), `purchase_date`* (date), `naming_series` (select), `asset_category` (link→Asset Category), `asset_owner` (select), `asset_owner_company` (link→Company), `supplier` (link→Supplier), `customer` (link→Customer), `custodian` (link→Employee), `cost_center` (link→Cost Center), `department` (link→Department), `disposal_date` (date), `journal_entry_for_scrap` (link→Journal Entry), `available_for_use_date` (date), `calculate_depreciation` (check), `opening_accumulated_depreciation` (currency), `finance_books` (table→Asset Finance Book), `depreciation_method` (select), `total_number_of_depreciations` (int), `frequency_of_depreciation` (int), `policy_number` (data), `insurer` (data), `insured_value` (data), `insurance_start_date` (date), `insurance_end_date` (date) … 14 more
(`*` = required.)


## `/api/v1/depreciation-models`: Depreciation model

- ERP: `account.depreciation.model` · ERPNext: `Asset Category`
- Meloo today: app partly built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `method` | enum | yes | linear, degressive, degressive_then_linear, no_depreciation |
| `methodNumber` | decimal | yes |  |
| `methodPeriod` | enum | yes | 1, 12 |
| `prorataComputationType` | enum | yes | none, constant_periods, daily_computation |
| `active` | boolean |  |  |
| `journalId` | ref |  | `account.journal` |
| `ledgerDepreciationAccountId` | ref |  | `account.account` |
| `ledgerExpenseAccountId` | ref |  | `account.account` |
| `ledgerRecoveryAccountId` | ref |  | `account.account` |
| `methodMode` | enum |  | duration, rate |
| `methodProgressFactor` | decimal |  |  |
| `name` | text |  |  |
| `salvageValuePercent` | decimal |  |  |
| `assetIds` | list |  | `account.asset.variant` |

**ERPNext `Asset Category`**: `asset_category_name`* (data), `accounts`* (table→Asset Category Account), `finance_books` (table→Asset Finance Book), `enable_cwip_accounting` (check), `non_depreciable_category` (check)
(`*` = required.)


## `/api/v1/loans`: Loan

- ERP: `account.loan` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned

- States (`state`): draft → running → closed → cancelled

- Actions: `POST /api/v1/loans/{id}/confirm`, `POST /api/v1/loans/{id}/pay`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `state` | enum | yes | draft, running, closed, cancelled |
| `active` | boolean |  |  |
| `amountBorrowed` | money |  |  |
| `assetGroupId` | ref |  | `account.asset.group` |
| `date` | date |  |  |
| `duration` | integer |  |  |
| `expenseAccountId` | ref |  | `account.account` |
| `interest` | money |  |  |
| `journalId` | ref |  | `account.journal` |
| `longTermAccountId` | ref |  | `account.account` |
| `shortTermAccountId` | ref |  | `account.account` |
| `skipUntilDate` | date |  |  |
| `lineIds` | list |  | `account.loan.line` |

**Nested `lines` (account.loan.line)**

| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `date` | date | yes |  |
| `loanId` | ref | yes | `account.loan` |
| `interest` | money |  |  |
| `principal` | money |  |  |
| `longTermTheoreticalBalance` | money |  |  |
| `payment` | money |  |  |
| `shortTermTheoreticalBalance` | money |  |  |


## `/api/v1/followup-levels`: Follow-up level

- ERP: `account_followup.followup.line` · ERPNext: `Dunning Type`
- Meloo today: app partly built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `createActivity` | boolean |  |  |
| `delay` | integer |  |  |
| `mailTemplateId` | ref |  | `mail.template` |
| `sendEmail` | boolean |  |  |
| `sendSms` | boolean |  |  |
| `smsTemplateId` | ref |  | `sms.template` |

**ERPNext `Dunning Type`**: `dunning_type`* (data), `company`* (link→Company), `dunning_fee` (currency), `dunning_letter_text` (table→Dunning Letter Text), `rate_of_interest` (float), `is_default` (check), `income_account` (link→Account), `cost_center` (link→Cost Center)
(`*` = required.)


## `/api/v1/tax-returns`: Tax return

- ERP: `account.return` · ERPNext: `Tax Withholding Entry`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/tax-returns/{id}/submit`, `POST /api/v1/tax-returns/{id}/lock`, `POST /api/v1/tax-returns/{id}/pay`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `auditStatus` | enum | yes | ongoing, done, paused |
| `dateFrom` | date | yes |  |
| `dateTo` | date | yes |  |
| `name` | text | yes |  |
| `typeId` | ref | yes | `account.return.type` |
| `active` | boolean |  |  |
| `dateLock` | date |  |  |
| `dateSubmission` | date |  |  |
| `genericStateOnlyPay` | enum |  | paid |
| `genericStateReview` | enum |  | reviewed |
| `genericStateReviewSubmit` | enum |  | reviewed, submitted |
| `genericStateTaxReport` | enum |  | reviewed, submitted, paid |
| `manuallyCreated` | boolean |  |  |
| `periodAmountToPay` | money |  |  |
| `reportOpenedOnce` | boolean |  |  |
| `state` | text |  |  |
| `taxUnitId` | ref |  | `account.tax.unit` |
| `totalAmountToPay` | money |  |  |
| `workingFileSheetId` | ref |  | `account.working.file.sheet` |
| `attachmentIds` | refs |  | `ir.attachment` |
| `auditAccountStatusIds` | list |  | `account.audit.account.status` |
| `checkIds` | list |  | `account.return.check` |
| `closingMoveIds` | list |  | `account.move` |
| `cycleIds` | refs |  | `account.return.audit.cycle` |
| `dateDeadline` (read-only) | date |  |  |

**ERPNext `Tax Withholding Entry`**: `party_type` (link→DocType), `party` (dynamic link), `tax_id` (data), `tax_withholding_category` (link→Tax Withholding Category), `tax_rate` (percent), `taxable_amount` (currency), `lower_deduction_certificate` (link→Lower Deduction Certificate), `status` (select), `currency` (link→Currency), `conversion_rate` (float), `withholding_doctype` (link→DocType), `withholding_name` (dynamic link), `taxable_doctype` (link→DocType), `taxable_name` (dynamic link), `taxable_date` (date), `withholding_date` (date), `under_withheld_reason` (select), `withholding_amount` (currency), `tax_withholding_group` (link→Tax Withholding Group), `company` (link→Company)
(`*` = required.)


## `/api/v1/tax-return-types`: Tax return type

- ERP: `account.return.type` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `category` | enum | yes | account_return, audit |
| `name` | text | yes |  |
| `statesWorkflow` | enum | yes | generic_state_review, generic_state_review_submit, generic_state_tax_report, generic_state_only_pay |
| `activeFallback` | boolean |  |  |
| `activeSelection` | enum |  | False, True |
| `autoGenerate` | boolean |  |  |
| `companyAdvanceTaxPaymentAccountId` | ref |  | `account.account` |
| `companyTaxPayableAccountId` | ref |  | `account.account` |
| `companyTaxReceivableAccountId` | ref |  | `account.account` |
| `countryId` | ref |  | `res.country` |
| `deadlineDaysDelay` | integer |  |  |
| `deadlinePeriodicity` | enum |  | monthly, 2_months, trimester, 4_months, semester, year, fiscalyear |
| `deadlineStartDate` | date |  |  |
| `defaultDeadlineDaysDelay` | integer |  |  |
| `defaultDeadlinePeriodicity` | enum |  | monthly, 2_months, trimester, 4_months, semester, year, fiscalyear |
| `defaultDeadlineStartDate` | date |  |  |
| `paymentPartnerBankId` | ref |  | `res.partner.bank` |
| `paymentPartnerId` | ref |  | `res.partner` |
| `reportId` | ref |  | `account.report` |
| `taxClosingRoundingLossAccountId` | ref |  | `account.account` |
| `taxClosingRoundingProfitAccountId` | ref |  | `account.account` |


## `/api/v1/financial-reports`: Financial report definition

- ERP: `account.report` · ERPNext: `Financial Report Template`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `activeFallback` | boolean |  |  |
| `activeSelection` | enum |  | False, True |
| `allowAccountAuditStatusOnLines` | boolean |  |  |
| `allowForeignVat` | boolean |  |  |
| `availabilityCondition` | enum |  | country, coa, always, consolidation |
| `chartTemplate` | enum |  | us, generic_coa, ae, ar_ri, ar_base, ar_ex, at, au… |
| `countryId` | ref |  | `res.country` |
| `currencyTranslation` | enum |  | current, cta |
| `customHandlerModelId` | ref |  | `ir.model` |
| `defaultOpeningDateFilter` | enum |  | this_year, this_quarter, this_month, today, previous_month, previous_quarter, previous_year, this_return_period… |
| `enableSnapshots` | boolean |  |  |
| `filterAccountType` | enum |  | both, payable, receivable, disabled |
| `filterAmlIrFilters` | boolean |  |  |
| `filterAnalyticGroupby` | boolean |  |  |
| `filterBudgets` | boolean |  |  |
| `filterCashBasis` | boolean |  |  |
| `filterDateRange` | boolean |  |  |
| `filterGrowthComparison` | boolean |  |  |
| `filterHide0Lines` | enum |  | by_default, optional, never |
| `filterHierarchy` | enum |  | by_default, optional, never |
| `filterJournals` | boolean |  |  |
| `filterLineComparison` | boolean |  |  |
| `filterMultiCompany` | enum |  | selector, tax_units |
| `filterPartner` | boolean |  |  |
| `filterPeriodComparison` | boolean |  |  |
| `filterShowDraft` | boolean |  |  |
| `filterUnfoldAll` | boolean |  |  |
| `filterUnreconciled` | boolean |  |  |
| `forcePdfEngine` | enum |  | html, wkhtmltopdf |
| `groupby` | text |  |  |
| `integerRounding` | enum |  | HALF-UP, UP, DOWN |
| `loadMoreLimit` | integer |  |  |
| `onlyTaxExigible` | boolean |  |  |
| `rootReportId` | ref |  | `account.report` |
| `searchBar` | boolean |  |  |
| `userGroupby` | text |  |  |
| `columnIds` | list |  | `account.report.column` |
| `horizontalGroupIds` | refs |  | `account.report.horizontal.group` |
| `lineIds` | list |  | `account.report.line` |
| `returnTypeIds` | list |  | `account.return.type` |
| `sectionMainReportIds` | refs |  | `account.report` |
| `sectionReportIds` | refs |  | `account.report` |
| `snapshotIds` | list |  | `account.report.snapshot` |
| `variantReportIds` | list |  | `account.report` |

**ERPNext `Financial Report Template`**: `template_name`* (data), `report_type`* (select), `module` (link→Module Def), `rows` (table→Financial Report Row), `disabled` (check)
(`*` = required.)


## `/api/v1/payment-providers`: Online payment provider

- ERP: `payment.provider` · ERPNext: `Payment Gateway Account`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/payment-providers/{id}/enable`, `POST /api/v1/payment-providers/{id}/test`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `code` | enum | yes | none, custom, demo |
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `allowExpressCheckout` | boolean |  |  |
| `allowTokenization` | boolean |  |  |
| `authMsg` | html |  |  |
| `cancelMsg` | html |  |  |
| `captureManually` | boolean |  |  |
| `customMode` | enum |  | pay_on_invoice, wire_transfer, cash_on_delivery |
| `doneMsg` | html |  |  |
| `expressCheckoutFormViewId` | ref |  | `ir.ui.view` |
| `inlineFormViewId` | ref |  | `ir.ui.view` |
| `maximumAmount` | money |  |  |
| `minimumAmount` | money |  |  |
| `moduleId` | ref |  | `ir.module.module` |
| `partnerBankId` | ref |  | `res.partner.bank` |
| `pendingMsg` | html |  |  |
| `preMsg` | html |  |  |
| `qrCode` | boolean |  |  |
| `redirectFormViewId` | ref |  | `ir.ui.view` |
| `soReferenceType` | enum |  | so_name, partner |
| `tokenInlineFormViewId` | ref |  | `ir.ui.view` |
| `availableCountryIds` | refs |  | `res.country` |
| `availableCurrencyIds` | refs |  | `res.currency` |
| `availablePricelistIds` | refs |  | `product.pricelist` |
| `paymentMethodIds` | list |  | `payment.method` |
| `paymentTokenIds` | list |  | `payment.token` |
| `paymentTransactionIds` | list |  | `payment.transaction` |

**ERPNext `Payment Gateway Account`**: `payment_gateway`* (link→Payment Gateway), `payment_account`* (link→Account), `company`* (link→Company), `is_default` (check), `currency` (read only), `message` (small text), `payment_channel` (select)
(`*` = required.)

