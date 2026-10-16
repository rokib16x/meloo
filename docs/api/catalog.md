# API: Products and prices

Products, variants, categories, units, price lists.

Conventions (paths, filters, paging, errors, actions, webhooks) are in [../12-api-spec.md](../12-api-spec.md). Every resource below lists the **ERP model** and **ERPNext document type** it corresponds to, the **fields** to expose (our camelCase name, type, required, what it points to), the **actions** that change state, and whether **Meloo has the app and the API today**. Field lists come from the live demo and the ERPNext source and are the starting point for each resource's schema; trim and rename in the module's own service, never copy their wording.

## `/api/v1/products`: Product

- ERP: `product.template` · ERPNext: `Item`
- Meloo today: app built; **API live**

- Actions: `POST /api/v1/products/{id}/archive`, `POST /api/v1/products/{id}/duplicate`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `invoicePolicy` | enum | yes | order, delivery |
| `name` | text | yes |  |
| `type` | enum | yes | consu, service, combo |
| `uomId` | ref | yes | `uom.uom` |
| `urbanpiperMealType` | enum | yes | 1, 2, 3, 4 |
| `productVariantIds` | list | yes | `product.product` |
| `active` | boolean |  |  |
| `allowOneTimeSale` | boolean |  |  |
| `allowOutOfStockOrder` | boolean |  |  |
| `allowProratedPrice` | boolean |  |  |
| `availableInPos` | boolean |  |  |
| `availableThreshold` | decimal |  |  |
| `barcode` | text |  |  |
| `baseUnitId` | ref |  | `product.base.unit` |
| `categoryId` | ref |  | `product.category` |
| `compareListPrice` | money |  |  |
| `defaultCode` | text |  |  |
| `description` | html |  |  |
| `descriptionEcommerce` | html |  |  |
| `descriptionPicking` | text |  |  |
| `descriptionPickingin` | text |  |  |
| `descriptionPickingout` | text |  |  |
| `descriptionPurchase` | text |  |  |
| `descriptionSale` | text |  |  |
| `dropzoneAbovePrice` | html |  |  |
| `dropzoneAboveSpecification` | html |  |  |
| `salePrice` | decimal |  |  |
| `lotSequenceId` | ref |  | `ir.sequence` |
| `lotValuated` | boolean |  |  |
| `minimumQuantity` | integer |  |  |
| `outOfStockMessage` | html |  |  |
| `pickupTime` | decimal |  |  |
| `planningEnabled` | boolean |  |  |
| `planningRoleId` | ref |  | `planning.role` |
| `posSequence` | integer |  |  |
| `preparationTime` | decimal |  |  |
| `productAddMode` | enum |  | configurator, matrix |
| `projectId` | ref |  | `project.project` |
| `projectTemplateId` | ref |  | `project.project` |
| `propertyAccountExpenseId` | ref |  | `account.account` |
| `propertyAccountIncomeId` | ref |  | `account.account` |
| `propertyStockInventory` | ref |  | `stock.location` |
| `propertyStockProduction` | ref |  | `stock.location` |
| `publicDescription` | html |  |  |
| `publishOn` | datetime |  |  |

_Showing 45 of 95 stored fields; the rest are computed or technical._

**ERPNext `Item`**: `item_code`* (data), `item_group`* (link→Item Group), `stock_uom`* (link→UOM), `naming_series` (select), `variant_of` (link→Item), `item_name` (data), `disabled` (check), `allow_alternative_item` (check), `is_stock_item` (check), `include_item_in_manufacturing` (check), `valuation_rate` (currency), `standard_rate` (currency), `is_fixed_asset` (check), `asset_category` (link→Asset Category), `asset_naming_series` (select), `brand` (link→Brand), `description` (text editor), `barcodes` (table→Item Barcode), `shelf_life_in_days` (int), `end_of_life` (date), `default_material_request_type` (select), `valuation_method` (select), `warranty_period` (data), `weight_per_unit` (float), `weight_uom` (link→UOM), `reorder_levels` (table→Item Reorder), `uoms` (table→UOM Conversion Detail), `has_batch_no` (check) … 49 more
(`*` = required.)


## `/api/v1/product-variants`: Product variant

- ERP: `product.product` · ERPNext: `Item`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `productTmplId` | ref | yes | `product.template` |
| `active` | boolean |  |  |
| `barcode` | text |  |  |
| `baseUnitId` | ref |  | `product.base.unit` |
| `countryOfOrigin` | ref |  | `res.country` |
| `defaultCode` | text |  |  |
| `hsCode` | text |  |  |
| `lstPrice` | decimal |  |  |
| `cost` | decimal |  |  |
| `variantRibbonId` | ref |  | `product.ribbon` |
| `volume` | decimal |  |  |
| `weight` | decimal |  |  |
| `additionalProductTagIds` | refs |  | `product.tag` |
| `bomLineIds` | list |  | `mrp.bom.line` |
| `eventTicketIds` | list |  | `event.event.ticket` |
| `expenseJobPositionLimitIds` | list |  | `hr.expense.product.job.position.limit` |
| `extraUomIds` | refs |  | `uom.uom` |
| `orderpointIds` | list |  | `stock.warehouse.orderpoint` |
| `productDocumentIds` | list |  | `product.document` |
| `productTemplateAttributeValueIds` | refs |  | `product.template.attribute.value` |
| `productTemplateVariantValueIds` | refs |  | `product.template.attribute.value` |
| `productUomIds` | list |  | `product.uom` |
| `purchaseOrderLineIds` | list |  | `purchase.order.line` |
| `putawayRuleIds` | list |  | `stock.putaway.rule` |
| `stockMoveIds` | list |  | `stock.move` |
| `stockQuantIds` | list |  | `stock.quant` |
| `storageCategoryCapacityIds` | list |  | `stock.storage.category.capacity` |
| `variantBomIds` | list |  | `mrp.bom` |

**ERPNext `Item`**: `item_code`* (data), `item_group`* (link→Item Group), `stock_uom`* (link→UOM), `naming_series` (select), `variant_of` (link→Item), `item_name` (data), `disabled` (check), `allow_alternative_item` (check), `is_stock_item` (check), `include_item_in_manufacturing` (check), `valuation_rate` (currency), `standard_rate` (currency), `is_fixed_asset` (check), `asset_category` (link→Asset Category), `asset_naming_series` (select), `brand` (link→Brand), `description` (text editor), `barcodes` (table→Item Barcode), `shelf_life_in_days` (int), `end_of_life` (date), `default_material_request_type` (select), `valuation_method` (select), `warranty_period` (data), `weight_per_unit` (float), `weight_uom` (link→UOM), `reorder_levels` (table→Item Reorder), `uoms` (table→UOM Conversion Detail), `has_batch_no` (check) … 49 more
(`*` = required.)


## `/api/v1/product-categories`: Product category

- ERP: `product.category` · ERPNext: `Item Group`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `packagingReserveMethod` | enum |  | full, partial |
| `parentId` | ref |  | `product.category` |
| `propertyAccountBilledNotReceivedId` | ref |  | `account.account` |
| `propertyAccountBillsToReceiveId` | ref |  | `account.account` |
| `propertyAccountExpenseCategId` | ref |  | `account.account` |
| `propertyAccountIncomeCategId` | ref |  | `account.account` |
| `propertyAccountInvoicedNotDeliveredId` | ref |  | `account.account` |
| `propertyAccountInvoicesToIssueId` | ref |  | `account.account` |
| `propertyCostMethod` | enum |  | standard, average, fifo |
| `propertyPriceDifferenceAccountId` | ref |  | `account.account` |
| `propertyStockAccountProductionCostId` | ref |  | `account.account` |
| `propertyStockJournal` | ref |  | `account.journal` |
| `propertyStockValuationAccountId` | ref |  | `account.account` |
| `propertyValuation` | enum |  | periodic, real_time |
| `removalStrategyId` | ref |  | `product.removal` |
| `childId` | list |  | `product.category` |
| `putawayRuleIds` | list |  | `stock.putaway.rule` |
| `routeIds` | refs |  | `stock.route` |

**ERPNext `Item Group`**: `item_group_name`* (data), `parent_item_group` (link→Item Group), `is_group` (check), `item_group_defaults` (table→Item Default), `taxes` (table→Item Tax)
(`*` = required.)


## `/api/v1/product-attributes`: Product attribute

- ERP: `product.attribute` · ERPNext: `Item Attribute`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `createVariant` | enum | yes | always, dynamic, no_variant |
| `displayType` | enum | yes | radio, pills, select, color, multi, image, range |
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `categoryId` | ref |  | `product.attribute.category` |
| `externalIdentifier` | text |  |  |
| `visibility` | enum |  | visible, hidden |
| `attributeLineIds` | list |  | `product.template.attribute.line` |
| `templateValueIds` | list |  | `product.template.attribute.value` |
| `valueIds` | list |  | `product.attribute.value` |

**ERPNext `Item Attribute`**: `attribute_name`* (data), `numeric_values` (check), `from_range` (float), `increment` (float), `to_range` (float), `item_attribute_values` (table→Item Attribute Value), `disabled` (check)
(`*` = required.)


## `/api/v1/product-tags`: Product tag

- ERP: `product.tag` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `posDescription` | html |  |  |
| `visibleToCustomers` | boolean |  |  |
| `productProductIds` | refs |  | `product.product` |
| `productTemplateIds` | refs |  | `product.template` |


## `/api/v1/units`: Unit of measure

- ERP: `uom.uom` · ERPNext: `UOM`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `relativeFactor` | decimal | yes |  |
| `active` | boolean |  |  |
| `packageTypeId` | ref |  | `stock.package.type` |
| `relativeUomId` | ref |  | `uom.uom` |
| `timesheetWidget` | text |  |  |
| `uneceCode` | text |  |  |
| `productUomIds` | list |  | `product.uom` |
| `relatedUomIds` | list |  | `uom.uom` |
| `factor` (read-only) | decimal |  |  |

**ERPNext `UOM`**: `uom_name`* (data), `must_be_whole_number` (check), `enabled` (check), `symbol` (data), `common_code` (data), `description` (small text), `category` (link→UOM Category)
(`*` = required.)


## `/api/v1/unit-categories`: Unit category

- ERP: `uom.category` · ERPNext: `UOM Conversion Factor`
- Meloo today: app partly built; API planned


_ERP model not exposed in the demo user's menus; design from ERPNext below and the app's own needs._

**ERPNext `UOM Conversion Factor`**: `category`* (link→UOM Category), `from_uom`* (link→UOM), `to_uom`* (link→UOM), `value`* (float)
(`*` = required.)


## `/api/v1/pricelists`: Price list

- ERP: `product.pricelist` · ERPNext: `Price List`
- Meloo today: app built; API planned

- Actions: `POST /api/v1/pricelists/{id}/duplicate`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `code` | text |  |  |
| `selectable` | boolean |  |  |
| `taxDisplay` | enum |  | tax_included, tax_excluded |
| `countryGroupIds` | refs |  | `res.country.group` |
| `itemIds` | list |  | `product.pricelist.item` |

**Nested `lines` (product.pricelist.item)**

| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `base` | enum | yes | list_price, standard_price, pricelist |
| `computePrice` | enum | yes | discount, markup, fixed |
| `appliedOn` | enum | yes | 0_product_variant, 1_product, 2_product_category, 3_global |
| `basePricelistId` | ref |  | `product.pricelist` |
| `categoryId` | ref |  | `product.category` |
| `dateEnd` | datetime |  |  |
| `dateStart` | datetime |  |  |
| `fixedPrice` | decimal |  |  |
| `minQuantity` | decimal |  |  |
| `planId` | ref |  | `sale.subscription.plan` |
| `priceDiscount` | decimal |  |  |
| `priceMaxMargin` | decimal |  |  |
| `priceMinMargin` | decimal |  |  |
| `priceRound` | decimal |  |  |
| `priceSurcharge` | decimal |  |  |
| `pricelistId` | ref |  | `product.pricelist` |
| `productId` | ref |  | `product.product` |
| `productTmplId` | ref |  | `product.template` |
| `uomId` | ref |  | `uom.uom` |

**ERPNext `Price List`**: `price_list_name`* (data), `currency`* (link→Currency), `enabled` (check), `buying` (check), `selling` (check), `price_not_uom_dependent` (check), `countries` (table→Price List Country)
(`*` = required.)


## `/api/v1/vendor-prices`: Vendor price

- ERP: `product.supplierinfo` · ERPNext: `Item Price`, `Item Supplier`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `delay` | integer | yes |  |
| `minQty` | decimal | yes |  |
| `contactId` | ref | yes | `res.partner` |
| `productTmplId` | ref | yes | `product.template` |
| `uomId` | ref | yes | `uom.uom` |
| `dateEnd` | date |  |  |
| `dateStart` | date |  |  |
| `discount` | decimal |  |  |
| `price` | decimal |  |  |
| `productCode` | text |  |  |
| `productId` | ref |  | `product.product` |
| `productName` | text |  |  |
| `purchaseRequisitionLineId` | ref |  | `purchase.requisition.line` |

**ERPNext `Item Price`**: `item_code`* (link→Item), `uom`* (link→UOM), `price_list`* (link→Price List), `price_list_rate`* (currency), `packing_unit` (int), `item_name` (data), `brand` (link→Brand), `item_description` (text editor), `customer` (link→Customer), `supplier` (link→Supplier), `buying` (check), `selling` (check), `currency` (link→Currency), `valid_from` (date), `lead_time_days` (int), `valid_upto` (date), `note` (text), `reference` (data), `batch_no` (link→Batch)
(`*` = required.)

**ERPNext `Item Supplier`**: `supplier`* (link→Supplier), `supplier_part_no` (data)
(`*` = required.)


## `/api/v1/combos`: Combo / bundle

- ERP: `product.combo` · ERPNext: `Product Bundle`
- Meloo today: app partly built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `qtyFree` | integer |  |  |
| `qtyMax` | integer |  |  |
| `comboItemIds` | list |  | `product.combo.item` |

**ERPNext `Product Bundle`** (submittable: draft → submitted → cancelled): `new_item_code`* (link→Item), `items`* (table→Product Bundle Item), `description` (data), `is_active` (check), `disabled` (check), `amended_from` (link→Product Bundle)
(`*` = required.)

