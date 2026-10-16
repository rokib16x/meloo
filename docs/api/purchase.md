# API: Purchasing

Requests for quotation, orders, agreements.

Conventions (paths, filters, paging, errors, actions, webhooks) are in [../12-api-spec.md](../12-api-spec.md). Every resource below lists the **ERP model** and **ERPNext document type** it corresponds to, the **fields** to expose (our camelCase name, type, required, what it points to), the **actions** that change state, and whether **Meloo has the app and the API today**. Field lists come from the live demo and the ERPNext source and are the starting point for each resource's schema; trim and rename in the module's own service, never copy their wording.

## `/api/v1/purchase-orders`: Request for quotation / purchase order

- ERP: `purchase.order` · ERPNext: `Purchase Order`, `Request for Quotation`, `Supplier Quotation`
- Meloo today: app built; API planned

- States (`state`): draft → sent → to approve → purchase → cancel

- Actions: `POST /api/v1/purchase-orders/{id}/send`, `POST /api/v1/purchase-orders/{id}/confirm`, `POST /api/v1/purchase-orders/{id}/approve`, `POST /api/v1/purchase-orders/{id}/cancel`, `POST /api/v1/purchase-orders/{id}/receive`, `POST /api/v1/purchase-orders/{id}/create-bill`, `POST /api/v1/purchase-orders/{id}/lock`, `POST /api/v1/purchase-orders/{id}/unlock`, `POST /api/v1/purchase-orders/{id}/reset-to-draft`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `orderDate` | datetime | yes |  |
| `documentTaxMode` | enum | yes | tax_excluded, tax_included |
| `name` | text | yes |  |
| `contactId` | ref | yes | `res.partner` |
| `pickingTypeId` | ref | yes | `stock.picking.type` |
| `acknowledged` | boolean |  |  |
| `datePlanned` | datetime |  |  |
| `datePromised` | datetime |  |  |
| `destAddressId` | ref |  | `res.partner` |
| `fiscalPositionId` | ref |  | `account.fiscal.position` |
| `incotermId` | ref |  | `account.incoterms` |
| `incotermLocation` | text |  |  |
| `locked` | boolean |  |  |
| `note` | html |  |  |
| `origin` | text |  |  |
| `partnerRef` | text |  |  |
| `paymentTermId` | ref |  | `account.payment.term` |
| `priority` | enum |  | 0, 1 |
| `projectId` | ref |  | `project.project` |
| `receiptReminderEmail` | boolean |  |  |
| `reminderDateBeforeReceipt` | integer |  |  |
| `requisitionId` | ref |  | `purchase.requisition` |
| `ownerId` | ref |  | `res.users` |
| `orderLine` | list |  | `purchase.order.line` |
| `referenceIds` | refs |  | `stock.reference` |
| `taxTotal` (read-only) | money |  |  |
| `total` (read-only) | money |  |  |
| `amountTotalCc` (read-only) | money |  |  |
| `untaxedTotal` (read-only) | money |  |  |
| `currencyRate` (read-only) | decimal |  |  |
| `invoiceStatus` (read-only) | enum |  | no, to invoice, invoiced |
| `receiptStatus` (read-only) | enum |  | pending, partial, full |
| `state` (read-only) | enum |  | draft, sent, to approve, purchase, cancel |

**Nested `lines` (purchase.order.line)**

| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `orderId` | ref | yes | `purchase.order` |
| `unitPrice` | decimal | yes |  |
| `qty` | decimal | yes |  |
| `datePlanned` | datetime |  |  |
| `datePromised` | datetime |  |  |
| `discount` | decimal |  |  |
| `displayType` | enum |  | line_section, line_subsection, line_note |
| `forecastedLocationId` | ref |  | `stock.location` |
| `name` | text |  |  |
| `orderpointId` | ref |  | `stock.warehouse.orderpoint` |
| `productDescriptionVariants` | text |  |  |
| `productId` | ref |  | `product.product` |
| `propagateCancel` | boolean |  |  |
| `qtyReceived` | decimal |  |  |
| `qtyReceivedManual` | decimal |  |  |
| `saleLineId` | ref |  | `sale.order.line` |
| `technicalPriceUnit` | decimal |  |  |
| `uomId` | ref |  | `uom.uom` |
| `accrualMoveIds` | refs |  | `account.move` |
| `moveDestIds` | refs |  | `stock.move` |
| `productNoVariantAttributeValueIds` | refs |  | `product.template.attribute.value` |
| `taxIds` | refs |  | `account.tax` |

**ERPNext `Purchase Order`** (submittable: draft → submitted → cancelled): `naming_series`* (select), `supplier`* (link→Supplier), `company`* (link→Company), `transaction_date`* (date), `currency`* (link→Currency), `conversion_rate`* (float), `items`* (table→Purchase Order Item), `status`* (select), `title` (data), `supplier_name` (data), `schedule_date` (date), `order_confirmation_no` (data), `order_confirmation_date` (date), `amended_from` (link→Purchase Order), `customer` (link→Customer), `customer_name` (data), `customer_contact_person` (link→Contact), `customer_contact_display` (small text), `supplier_address` (link→Address), `contact_person` (link→Contact), `address_display` (text editor), `contact_display` (small text), `contact_mobile` (small text), `contact_email` (small text), `shipping_address` (link→Address), `shipping_address_display` (text editor), `buying_price_list` (link→Price List), `price_list_currency` (link→Currency) … 69 more
(`*` = required.)

**ERPNext `Request for Quotation`** (submittable: draft → submitted → cancelled): `naming_series`* (select), `company`* (link→Company), `transaction_date`* (date), `suppliers`* (table→Request for Quotation Supplier), `items`* (table→Request for Quotation Item), `status`* (select), `subject`* (data), `email_template` (link→Email Template), `message_for_supplier` (text editor), `tc_name` (link→Terms and Conditions), `terms` (text editor), `select_print_heading` (link→Print Heading), `letter_head` (link→Letter Head), `opportunity` (link→Opportunity), `amended_from` (link→Request for Quotation), `schedule_date` (date), `incoterm` (link→Incoterm), `named_place` (data), `send_attached_files` (check), `send_document_print` (check), `billing_address` (link→Address), `billing_address_display` (text editor), `mfs_html` (code), `shipping_address` (link→Address), `shipping_address_display` (text editor), `title` (data)
(`*` = required.)


## `/api/v1/purchase-agreements`: Purchase agreement

- ERP: `purchase.requisition` · ERPNext: `Blanket Order`
- Meloo today: app not built; API planned

- States (`state`): draft → confirmed → done → cancel

- Actions: `POST /api/v1/purchase-agreements/{id}/confirm`, `POST /api/v1/purchase-agreements/{id}/close`, `POST /api/v1/purchase-agreements/{id}/create-rfq`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `pickingTypeId` | ref | yes | `stock.picking.type` |
| `requisitionType` | enum | yes | blanket_order, purchase_template |
| `state` | enum | yes | draft, confirmed, done, cancel |
| `name` (read-only) | text | yes |  |
| `active` | boolean |  |  |
| `dateEnd` | date |  |  |
| `dateStart` | date |  |  |
| `description` | html |  |  |
| `reference` | text |  |  |
| `ownerId` | ref |  | `res.users` |
| `vendorId` | ref |  | `res.partner` |
| `warehouseId` | ref |  | `stock.warehouse` |
| `lineIds` | list |  | `purchase.requisition.line` |
| `purchaseIds` | list |  | `purchase.order` |

**Nested `lines` (purchase.requisition.line)**

| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `requisitionId` | ref | yes | `purchase.requisition` |
| `displayType` | enum |  | line_section, line_subsection, line_note |
| `moveDestId` | ref |  | `stock.move` |
| `name` | text |  |  |
| `unitPrice` | decimal |  |  |
| `productDescriptionVariants` | text |  |  |
| `productId` | ref |  | `product.product` |
| `qty` | decimal |  |  |
| `uomId` | ref |  | `uom.uom` |
| `supplierInfoIds` | list |  | `product.supplierinfo` |
| `priceSubtotal` | money |  |  |

**ERPNext `Blanket Order`** (submittable: draft → submitted → cancelled): `naming_series`* (select), `blanket_order_type`* (select), `from_date`* (date), `to_date`* (date), `company`* (link→Company), `currency`* (link→Currency), `conversion_rate`* (float), `items`* (table→Blanket Order Item), `customer` (link→Customer), `customer_name` (data), `supplier` (link→Supplier), `supplier_name` (data), `status` (select), `selling_price_list` (link→Price List), `buying_price_list` (link→Price List), `price_list_currency` (link→Currency), `plc_conversion_rate` (float), `amended_from` (link→Blanket Order), `tc_name` (link→Terms and Conditions), `terms` (text editor), `order_no` (data), `order_date` (date)
(`*` = required.)

