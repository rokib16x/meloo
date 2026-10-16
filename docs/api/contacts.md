# API: Contacts

Customers, suppliers, people, banks.

Conventions (paths, filters, paging, errors, actions, webhooks) are in [../12-api-spec.md](../12-api-spec.md). Every resource below lists the **ERP model** and **ERPNext document type** it corresponds to, the **fields** to expose (our camelCase name, type, required, what it points to), the **actions** that change state, and whether **Meloo has the app and the API today**. Field lists come from the live demo and the ERPNext source and are the starting point for each resource's schema; trim and rename in the module's own service, never copy their wording.

## `/api/v1/contacts`: Contact (customer, supplier, person)

- ERP: `res.partner` · ERPNext: `Customer`, `Supplier`, `Contact`, `Address`
- Meloo today: app built; **API live**

- Actions: `POST /api/v1/contacts/{id}/merge`, `POST /api/v1/contacts/{id}/archive`, `POST /api/v1/contacts/{id}/send-statement`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `autopostBills` | enum | yes | always, ask, never |
| `groupOn` | enum | yes | default, 1, 2, 3, 4, 5, 6, 7 |
| `groupRfq` | enum | yes | default, day, week, all |
| `active` | boolean |  |  |
| `barcode` | text |  |  |
| `box1099Id` | ref |  | `l10n_us.1099_box` |
| `buyerId` | ref |  | `res.users` |
| `calendarLastNotifAck` | datetime |  |  |
| `city` | text |  |  |
| `cityId` | ref |  | `res.city` |
| `comment` | html |  |  |
| `countryId` | ref |  | `res.country` |
| `creditLimit` | decimal |  |  |
| `customerRank` | integer |  |  |
| `dateLocalization` | date |  |  |
| `email` | text |  |  |
| `employee` | boolean |  |  |
| `followupNextActionDate` | date |  |  |
| `followupReminderType` | enum |  | automatic, manual |
| `followupResponsibleId` | ref |  | `res.users` |
| `function` | text |  |  |
| `ignoreAbnormalInvoiceAmount` | boolean |  |  |
| `ignoreAbnormalInvoiceDate` | boolean |  |  |
| `incotermId` | ref |  | `account.incoterms` |
| `incotermLocation` | text |  |  |
| `industryId` | ref |  | `res.partner.industry` |
| `invoiceSendingMethod` | enum |  | manual, email |
| `invoiceTemplatePdfReportId` | ref |  | `ir.actions.report` |
| `lang` | enum |  | en_US |
| `name` | text |  |  |
| `parentId` | ref |  | `res.partner` |
| `partnerLatitude` | decimal |  |  |
| `partnerLongitude` | decimal |  |  |
| `phone` | text |  |  |
| `pickingWarnMsg` | text |  |  |
| `pickupDeliveryMethodId` | ref |  | `delivery.carrier` |
| `propertyAccountPayableId` | ref |  | `account.account` |
| `propertyAccountPositionId` | ref |  | `account.fiscal.position` |
| `propertyAccountReceivableId` | ref |  | `account.account` |
| `propertyDeliveryCarrierId` | ref |  | `delivery.carrier` |
| `propertyInboundPaymentMethodLineId` | ref |  | `account.payment.method.line` |
| `propertyOutboundPaymentMethodLineId` | ref |  | `account.payment.method.line` |
| `propertyPaymentTermId` | ref |  | `account.payment.term` |
| `propertyPurchaseCurrencyId` | ref |  | `res.currency` |
| `propertyStockCustomer` | ref |  | `stock.location` |

_Showing 45 of 107 stored fields; the rest are computed or technical._

**ERPNext `Customer`**: `customer_name`* (data), `customer_type`* (select), `naming_series` (select), `gender` (link→Gender), `default_bank_account` (link→Bank Account), `lead_name` (link→Lead), `account_manager` (link→User), `customer_group` (link→Customer Group), `territory` (link→Territory), `tax_id` (data), `tax_category` (link→Tax Category), `disabled` (check), `is_internal_customer` (check), `represents_company` (link→Company), `companies` (table→Allowed To Transact With), `default_currency` (link→Currency), `default_price_list` (link→Price List), `language` (link→Language), `website` (data), `customer_primary_contact` (link→Contact), `customer_primary_address` (link→Address), `accounts` (table→Party Account), `payment_terms` (link→Payment Terms Template), `customer_details` (text), `market_segment` (link→Market Segment), `industry` (link→Industry Type), `is_frozen` (check), `on_hold` (check) … 19 more
(`*` = required.)

**ERPNext `Supplier`**: `supplier_name`* (data), `supplier_type`* (select), `naming_series` (select), `country` (link→Country), `default_bank_account` (link→Bank Account), `tax_id` (data), `tax_category` (link→Tax Category), `tax_withholding_category` (link→Tax Withholding Category), `is_transporter` (check), `is_internal_supplier` (check), `represents_company` (link→Company), `supplier_group` (link→Supplier Group), `language` (link→Language), `disabled` (check), `companies` (table→Allowed To Transact With), `default_currency` (link→Currency), `default_price_list` (link→Price List), `payment_terms` (link→Payment Terms Template), `on_hold` (check), `hold_type` (select), `release_date` (date), `accounts` (table→Party Account), `website` (data), `supplier_details` (text), `is_frozen` (check), `allow_purchase_invoice_creation_without_purchase_order` (check), `allow_purchase_invoice_creation_without_purchase_receipt` (check), `supplier_primary_contact` (link→Contact) … 8 more
(`*` = required.)


## `/api/v1/contact-tags`: Contact tag

- ERP: `res.partner.category` · ERPNext: `Customer Group`, `Supplier Group`
- Meloo today: app partly built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `parentId` | ref |  | `res.partner.category` |
| `childIds` | list |  | `res.partner.category` |
| `partnerIds` | refs |  | `res.partner` |

**ERPNext `Customer Group`**: `customer_group_name`* (data), `parent_customer_group` (link→Customer Group), `is_group` (check), `default_price_list` (link→Price List), `payment_terms` (link→Payment Terms Template), `accounts` (table→Party Account), `credit_limits` (table→Customer Credit Limit)
(`*` = required.)

**ERPNext `Supplier Group`**: `supplier_group_name`* (data), `parent_supplier_group` (link→Supplier Group), `is_group` (check), `payment_terms` (link→Payment Terms Template), `accounts` (table→Party Account)
(`*` = required.)


## `/api/v1/industries`: Industry

- ERP: `res.partner.industry` · ERPNext: `Industry Type`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `active` | boolean |  |  |
| `fullName` | text |  |  |
| `name` | text |  |  |

**ERPNext `Industry Type`**: `industry`* (data)
(`*` = required.)


## `/api/v1/banks`: Bank

- ERP: `res.bank` · ERPNext: `Bank`
- Meloo today: app not built; API planned


_ERP model not exposed in the demo user's menus; design from ERPNext below and the app's own needs._

**ERPNext `Bank`**: `bank_name`* (data), `swift_number` (data), `website` (data), `bank_transaction_mapping` (table→Bank Transaction Mapping)
(`*` = required.)


## `/api/v1/bank-accounts`: Contact bank account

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

