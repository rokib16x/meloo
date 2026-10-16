# API: Inventory

Transfers, warehouses, lots, counts, rules.

Conventions (paths, filters, paging, errors, actions, webhooks) are in [../12-api-spec.md](../12-api-spec.md). Every resource below lists the **ERP model** and **ERPNext document type** it corresponds to, the **fields** to expose (our camelCase name, type, required, what it points to), the **actions** that change state, and whether **Meloo has the app and the API today**. Field lists come from the live demo and the ERPNext source and are the starting point for each resource's schema; trim and rename in the module's own service, never copy their wording.

## `/api/v1/transfers`: Transfer (receipt, delivery, internal)

- ERP: `stock.picking` · ERPNext: `Delivery Note`, `Purchase Receipt`, `Stock Entry`
- Meloo today: app partly built; API planned

- States (`state`): draft → waiting → confirmed → assigned → done → cancel

- Actions: `POST /api/v1/transfers/{id}/mark-todo`, `POST /api/v1/transfers/{id}/reserve`, `POST /api/v1/transfers/{id}/validate`, `POST /api/v1/transfers/{id}/return`, `POST /api/v1/transfers/{id}/cancel`, `POST /api/v1/transfers/{id}/print-label`, `POST /api/v1/transfers/{id}/unlock`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `toLocationId` | ref | yes | `stock.location` |
| `locationId` | ref | yes | `stock.location` |
| `moveType` | enum | yes | direct, one |
| `pickingTypeId` | ref | yes | `stock.picking.type` |
| `batchId` | ref |  | `stock.picking.batch` |
| `batchSequence` | integer |  |  |
| `carrierId` | ref |  | `delivery.carrier` |
| `carrierPrice` | decimal |  |  |
| `dateDone` | datetime |  |  |
| `note` | html |  |  |
| `origin` | text |  |  |
| `ownerId` | ref |  | `res.partner` |
| `contactId` | ref |  | `res.partner` |
| `posOrderId` | ref |  | `pos.order` |
| `posSessionId` | ref |  | `pos.session` |
| `printed` | boolean |  |  |
| `priority` | enum |  | 0, 1 |
| `projectId` | ref |  | `project.project` |
| `returnReasonId` | ref |  | `return.reason` |
| `saleId` | ref |  | `sale.order` |
| `scheduledDate` | datetime |  |  |
| `shippingWeight` | decimal |  |  |
| `ownerId` | ref |  | `res.users` |
| `backorderIds` | list |  | `stock.picking` |
| `moveIds` | list |  | `stock.move` |
| `moveLineIds` | list |  | `stock.move.line` |
| `packageHistoryIds` | refs |  | `stock.package.history` |
| `returnIds` | list |  | `stock.picking` |
| `backorderId` (read-only) | ref |  | `stock.picking` |
| `name` (read-only) | text |  |  |
| `returnId` (read-only) | ref |  | `stock.picking` |
| `state` (read-only) | enum |  | draft, waiting, confirmed, assigned, done, cancel |
| `weight` (read-only) | decimal |  |  |

**Nested `lines` (stock.move)**

| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `date` | datetime | yes |  |
| `toLocationId` | ref | yes | `stock.location` |
| `locationId` | ref | yes | `stock.location` |
| `procureMethod` | enum | yes | make_to_stock, make_to_order |
| `productId` | ref | yes | `product.product` |
| `qty` | decimal | yes |  |
| `uomId` | ref | yes | `uom.uom` |
| `accountMoveId` | ref |  | `account.move` |
| `additional` | boolean |  |  |
| `bomLineId` | ref |  | `mrp.bom.line` |
| `byproductId` | ref |  | `mrp.bom.byproduct` |
| `consumeUnbuildId` | ref |  | `mrp.unbuild` |
| `costShare` | decimal |  |  |
| `createdProductionId` | ref |  | `mrp.production` |
| `forecastedLocationId` | ref |  | `stock.location` |
| `nextSerial` | text |  |  |
| `operationId` | ref |  | `mrp.routing.workcenter` |
| `orderpointId` | ref |  | `stock.warehouse.orderpoint` |
| `origin` | text |  |  |
| `originReturnedMoveId` | ref |  | `stock.move` |
| `contactId` | ref |  | `res.partner` |
| `picked` | boolean |  |  |

**ERPNext `Delivery Note`** (submittable: draft → submitted → cancelled): `naming_series`* (select), `customer`* (link→Customer), `company`* (link→Company), `posting_date`* (date), `posting_time`* (time), `currency`* (link→Currency), `conversion_rate`* (float), `selling_price_list`* (link→Price List), `price_list_currency`* (link→Currency), `plc_conversion_rate`* (float), `items`* (table→Delivery Note Item), `status`* (select), `customer_name` (data), `amended_from` (link→Delivery Note), `set_posting_time` (check), `is_return` (check), `issue_credit_note` (check), `return_against` (link→Delivery Note), `po_no` (small text), `po_date` (date), `shipping_address_name` (link→Address), `shipping_address` (text editor), `shipping_contact_person` (link→Contact), `shipping_contact_display` (small text), `shipping_contact_mobile` (small text), `contact_person` (link→Contact), `contact_display` (small text), `customer_address` (link→Address) … 78 more
(`*` = required.)

**ERPNext `Purchase Receipt`** (submittable: draft → submitted → cancelled): `naming_series`* (select), `supplier`* (link→Supplier), `posting_date`* (date), `posting_time`* (time), `company`* (link→Company), `currency`* (link→Currency), `conversion_rate`* (float), `items`* (table→Purchase Receipt Item), `base_net_total`* (currency), `status`* (select), `title` (data), `supplier_name` (data), `supplier_delivery_note` (data), `set_posting_time` (check), `is_return` (check), `return_against` (link→Purchase Receipt), `supplier_address` (link→Address), `contact_person` (link→Contact), `address_display` (text editor), `contact_display` (small text), `contact_mobile` (small text), `contact_email` (small text), `shipping_address` (link→Address), `shipping_address_display` (text editor), `use_transaction_date_exchange_rate` (check), `buying_price_list` (link→Price List), `price_list_currency` (link→Currency), `plc_conversion_rate` (float) … 66 more
(`*` = required.)


## `/api/v1/stock-moves`: Stock move

- ERP: `stock.move.line` · ERPNext: `Stock Ledger Entry`
- Meloo today: app built; API planned

- States (`state`): draft → waiting → confirmed → partially_available → assigned → done → cancel


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `toLocationId` | ref | yes | `stock.location` |
| `locationId` | ref | yes | `stock.location` |
| `uomId` | ref | yes | `uom.uom` |
| `locationProcessed` | boolean |  |  |
| `lotId` | ref |  | `stock.lot` |
| `lotName` | text |  |  |
| `moveId` | ref |  | `stock.move` |
| `ownerId` | ref |  | `res.partner` |
| `packageHistoryId` | ref |  | `stock.package.history` |
| `packageId` | ref |  | `stock.package` |
| `picked` | boolean |  |  |
| `pickingId` | ref |  | `stock.picking` |
| `productId` | ref |  | `product.product` |
| `productionId` | ref |  | `mrp.production` |
| `quantity` | decimal |  |  |
| `resultPackageId` | ref |  | `stock.package` |
| `workorderId` | ref |  | `mrp.workorder` |
| `consumeLineIds` | refs |  | `stock.move.line` |
| `produceLineIds` | refs |  | `stock.move.line` |
| `quantityProductUom` (read-only) | decimal |  |  |
| `state` (read-only) | enum |  | draft, waiting, confirmed, partially_available, assigned, done, cancel |

**ERPNext `Stock Ledger Entry`** (submittable: draft → submitted → cancelled): `item_code` (link→Item), `serial_no` (long text), `batch_no` (data), `warehouse` (link→Warehouse), `posting_date` (date), `posting_time` (time), `voucher_type` (link→DocType), `voucher_no` (dynamic link), `voucher_detail_no` (data), `actual_qty` (float), `incoming_rate` (currency), `outgoing_rate` (currency), `stock_uom` (link→UOM), `qty_after_transaction` (float), `valuation_rate` (currency), `stock_value` (currency), `stock_value_difference` (currency), `stock_queue` (long text), `project` (link→Project), `company` (link→Company), `fiscal_year` (data), `is_cancelled` (check), `dependant_sle_voucher_detail_no` (data), `recalculate_rate` (check), `serial_and_batch_bundle` (link→Serial and Batch Bundle), `has_batch_no` (check), `has_serial_no` (check), `is_adjustment_entry` (check) … 2 more
(`*` = required.)


## `/api/v1/operation-types`: Operation type

- ERP: `stock.picking.type` · ERPNext: `Stock Entry Type`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `code` | enum | yes | incoming, outgoing, internal, mrp_operation |
| `createBackorder` | enum | yes | ask, always, never |
| `defaultLocationDestId` | ref | yes | `stock.location` |
| `defaultLocationSrcId` | ref | yes | `stock.location` |
| `moveType` | enum | yes | direct, one |
| `name` | text | yes |  |
| `reservationMethod` | enum | yes | at_confirm, manual, by_date |
| `restrictPutInPack` | enum | yes | mandatory, optional, no |
| `restrictScanDestLocation` | enum | yes | mandatory, optional, no |
| `restrictScanSourceLocation` | enum | yes | no, mandatory |
| `active` | boolean |  |  |
| `allocatedLocationId` | ref |  | `stock.location` |
| `analyticCosts` | boolean |  |  |
| `autoBatch` | boolean |  |  |
| `autoCloseProduction` | boolean |  |  |
| `autoConfirmProduction` | boolean |  |  |
| `autoPrintCarrierLabels` | boolean |  |  |
| `autoPrintDeliverySlip` | boolean |  |  |
| `autoPrintDoneMrpLot` | boolean |  |  |
| `autoPrintDoneMrpProductLabels` | boolean |  |  |
| `autoPrintDoneProductionOrder` | boolean |  |  |
| `autoPrintExportDocuments` | boolean |  |  |
| `autoPrintGeneratedMrpLot` | boolean |  |  |
| `autoPrintLotLabels` | boolean |  |  |
| `autoPrintMrpReceptionReport` | boolean |  |  |
| `autoPrintMrpReceptionReportLabels` | boolean |  |  |
| `autoPrintPackageLabel` | boolean |  |  |
| `autoPrintPackages` | boolean |  |  |
| `autoPrintProductLabels` | boolean |  |  |
| `autoPrintReceptionReport` | boolean |  |  |
| `autoPrintReceptionReportLabels` | boolean |  |  |
| `autoPrintReturnSlip` | boolean |  |  |
| `autoShowAllocationReport` | boolean |  |  |
| `barcode` | text |  |  |
| `barcodeAllowExtraProduct` | boolean |  |  |
| `barcodeDefaultSnlnGeneration` | enum |  | all, only_one |
| `barcodeValidationAfterDestLocation` | boolean |  |  |
| `barcodeValidationAllProductPacked` | boolean |  |  |
| `barcodeValidationFull` | boolean |  |  |
| `batchAutoConfirm` | boolean |  |  |
| `batchGroupByCarrier` | boolean |  |  |
| `batchGroupByDestLoc` | boolean |  |  |
| `batchGroupByDestination` | boolean |  |  |
| `batchGroupByPartner` | boolean |  |  |
| `batchGroupBySrcLoc` | boolean |  |  |

_Showing 45 of 71 stored fields; the rest are computed or technical._

**ERPNext `Stock Entry Type`**: `purpose`* (select), `add_to_transit` (check), `batch_split` (check), `is_standard` (check)
(`*` = required.)


## `/api/v1/warehouses`: Warehouse

- ERP: `stock.warehouse` · ERPNext: `Warehouse`
- Meloo today: app partly built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `code` | text | yes |  |
| `deliverySteps` | enum | yes | ship_only, pick_ship, pick_pack_ship |
| `lotStockId` | ref | yes | `stock.location` |
| `manufactureSteps` | enum | yes | mrp_one_step, pbm, pbm_sam |
| `name` | text | yes |  |
| `receptionSteps` | enum | yes | one_step, two_steps, three_steps |
| `viewLocationId` | ref | yes | `stock.location` |
| `active` | boolean |  |  |
| `buyPullId` | ref |  | `stock.rule` |
| `deliveryRouteId` | ref |  | `stock.route` |
| `inTypeId` | ref |  | `stock.picking.type` |
| `intTypeId` | ref |  | `stock.picking.type` |
| `manuTypeId` | ref |  | `stock.picking.type` |
| `manufactureMtoPullId` | ref |  | `stock.rule` |
| `manufacturePullId` | ref |  | `stock.rule` |
| `mtoPullId` | ref |  | `stock.rule` |
| `outTypeId` | ref |  | `stock.picking.type` |
| `packTypeId` | ref |  | `stock.picking.type` |
| `contactId` | ref |  | `res.partner` |
| `pbmLocId` | ref |  | `stock.location` |
| `pbmMtoPullId` | ref |  | `stock.rule` |
| `pbmRouteId` | ref |  | `stock.route` |
| `pbmTypeId` | ref |  | `stock.picking.type` |
| `pickTypeId` | ref |  | `stock.picking.type` |
| `posTypeId` | ref |  | `stock.picking.type` |
| `qcTypeId` | ref |  | `stock.picking.type` |
| `receptionRouteId` | ref |  | `stock.route` |
| `samLocId` | ref |  | `stock.location` |
| `samRuleId` | ref |  | `stock.rule` |
| `samTypeId` | ref |  | `stock.picking.type` |
| `storeTypeId` | ref |  | `stock.picking.type` |
| `whInputStockLocId` | ref |  | `stock.location` |
| `whOutputStockLocId` | ref |  | `stock.location` |
| `whPackStockLocId` | ref |  | `stock.location` |
| `whQcStockLocId` | ref |  | `stock.location` |
| `xdockTypeId` | ref |  | `stock.picking.type` |
| `resupplyRouteIds` | list |  | `stock.route` |
| `resupplyWhIds` | refs |  | `stock.warehouse` |
| `routeIds` | refs |  | `stock.route` |
| `vehicleMappingIds` | list |  | `planning.vehicle.warehouse` |

**ERPNext `Warehouse`**: `warehouse_name`* (data), `company`* (link→Company), `is_group` (check), `account` (link→Account), `phone_no` (data), `mobile_no` (data), `address_line_1` (data), `address_line_2` (data), `city` (data), `state` (data), `pin` (data), `parent_warehouse` (link→Warehouse), `warehouse_type` (link→Warehouse Type), `default_in_transit_warehouse` (link→Warehouse), `is_rejected_warehouse` (check), `customer` (link→Customer)
(`*` = required.)


## `/api/v1/locations`: Location

- ERP: `stock.location` · ERPNext: `Warehouse`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `usage` | enum | yes | supplier, view, internal, customer, inventory, production, transit |
| `active` | boolean |  |  |
| `barcode` | text |  |  |
| `cyclicInventoryFrequency` | integer |  |  |
| `locationId` | ref |  | `stock.location` |
| `removalStrategyId` | ref |  | `product.removal` |
| `replenishLocation` | boolean |  |  |
| `storageCategoryId` | ref |  | `stock.storage.category` |
| `valuationAccountId` | ref |  | `account.account` |
| `childIds` | list |  | `stock.location` |
| `incomingMoveLineIds` | list |  | `stock.move.line` |
| `outgoingMoveLineIds` | list |  | `stock.move.line` |
| `putawayRuleIds` | list |  | `stock.putaway.rule` |
| `quantIds` | list |  | `stock.quant` |
| `completeName` (read-only) | text |  |  |
| `lastInventoryDate` (read-only) | date |  |  |
| `nextInventoryDate` (read-only) | date |  |  |
| `warehouseId` (read-only) | ref |  | `stock.warehouse` |

**ERPNext `Warehouse`**: `warehouse_name`* (data), `company`* (link→Company), `is_group` (check), `account` (link→Account), `phone_no` (data), `mobile_no` (data), `address_line_1` (data), `address_line_2` (data), `city` (data), `state` (data), `pin` (data), `parent_warehouse` (link→Warehouse), `warehouse_type` (link→Warehouse Type), `default_in_transit_warehouse` (link→Warehouse), `is_rejected_warehouse` (check), `customer` (link→Customer)
(`*` = required.)


## `/api/v1/lots`: Lot / serial number

- ERP: `stock.lot` · ERPNext: `Batch`, `Serial No`
- Meloo today: app built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `productId` | ref | yes | `product.product` |
| `locationId` | ref |  | `stock.location` |
| `note` | html |  |  |
| `reference` | text |  |  |
| `cost` | decimal |  |  |
| `partnerIds` | refs |  | `res.partner` |
| `slotIds` | refs |  | `planning.slot` |

**ERPNext `Batch`**: `batch_id`* (data), `item`* (link→Item), `disabled` (check), `parent_batch` (link→Batch), `manufacturing_date` (date), `expiry_date` (date), `supplier` (link→Supplier), `reference_doctype` (link→DocType), `reference_name` (dynamic link), `description` (small text), `item_name` (data), `batch_qty` (float), `stock_uom` (link→UOM), `qty_to_produce` (float), `produced_qty` (float), `use_batchwise_valuation` (check), `allow_negative_stock_for_batch` (check)
(`*` = required.)

**ERPNext `Serial No`**: `serial_no`* (data), `item_code`* (link→Item), `company`* (link→Company), `item_name` (data), `description` (text), `item_group` (link→Item Group), `brand` (link→Brand), `asset` (link→Asset), `asset_status` (select), `location` (link→Location), `employee` (link→Employee), `maintenance_status` (select), `warranty_period` (int), `warranty_expiry_date` (date), `amc_expiry_date` (date), `work_order` (link→Work Order), `warehouse` (link→Warehouse), `batch_no` (link→Batch), `purchase_rate` (float), `status` (select), `customer` (link→Customer), `reference_doctype` (link→DocType), `reference_name` (dynamic link), `posting_date` (date)
(`*` = required.)


## `/api/v1/stock-levels`: Stock on hand

- ERP: `stock.quant` · ERPNext: `Bin`
- Meloo today: app built; **API live**

- Actions: `POST /api/v1/stock-levels/{id}/apply-count`, `POST /api/v1/stock-levels/{id}/set-count`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `locationId` | ref | yes | `stock.location` |
| `productId` | ref | yes | `product.product` |
| `reservedQuantity` (read-only) | decimal | yes |  |
| `accountingDate` | date |  |  |
| `inventoryDate` | date |  |  |
| `inventoryQuantity` | decimal |  |  |
| `inventoryQuantitySet` | boolean |  |  |
| `lotId` | ref |  | `stock.lot` |
| `ownerId` | ref |  | `res.partner` |
| `packageId` | ref |  | `stock.package` |
| `ownerId` | ref |  | `res.users` |
| `inventoryDiffQuantity` (read-only) | decimal |  |  |
| `quantity` (read-only) | decimal |  |  |

**ERPNext `Bin`**: `warehouse`* (link→Warehouse), `item_code`* (link→Item), `reserved_qty` (float), `actual_qty` (float), `ordered_qty` (float), `indented_qty` (float), `planned_qty` (float), `projected_qty` (float), `reserved_qty_for_production` (float), `reserved_qty_for_sub_contract` (float), `stock_uom` (link→UOM), `company` (link→Company), `valuation_rate` (float), `stock_value` (float), `reserved_qty_for_production_plan` (float), `reserved_stock` (float)
(`*` = required.)


## `/api/v1/reorder-rules`: Reordering rule

- ERP: `stock.warehouse.orderpoint` · ERPNext: `Item Reorder`
- Meloo today: app built; API planned

- Actions: `POST /api/v1/reorder-rules/{id}/order-now`, `POST /api/v1/reorder-rules/{id}/snooze`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `dailyDemand` | decimal | yes |  |
| `locationId` | ref | yes | `stock.location` |
| `minMaxBasedOn` | enum | yes | one_week, one_month, three_months, one_year, last_year, last_year_2, last_year_3, last_year_quarter… |
| `minMaxBasedOnFactor` | integer | yes |  |
| `productId` | ref | yes | `product.product` |
| `productMaxQty` | decimal | yes |  |
| `productMinQty` | decimal | yes |  |
| `trigger` | enum | yes | auto, manual |
| `warehouseId` | ref | yes | `stock.warehouse` |
| `name` (read-only) | text | yes |  |
| `active` | boolean |  |  |
| `bomId` | ref |  | `mrp.bom` |
| `qtyToOrderManual` | decimal |  |  |
| `replenishmentUomId` | ref |  | `uom.uom` |
| `routeId` | ref |  | `stock.route` |
| `snoozedUntil` | date |  |  |
| `supplierId` | ref |  | `product.supplierinfo` |
| `deadlineDate` (read-only) | date |  |  |
| `qtyToOrderComputed` (read-only) | decimal |  |  |

**ERPNext `Item Reorder`**: `warehouse`* (link→Warehouse), `material_request_type`* (select), `warehouse_group` (link→Warehouse), `warehouse_reorder_level` (float), `warehouse_reorder_qty` (float)
(`*` = required.)


## `/api/v1/scrap-orders`: Scrap

- ERP: `stock.scrap` · ERPNext: `Stock Entry`
- Meloo today: app partly built; API planned

- Actions: `POST /api/v1/scrap-orders/{id}/validate`


_ERP model not exposed in the demo user's menus; design from ERPNext below and the app's own needs._

**ERPNext `Stock Entry`** (submittable: draft → submitted → cancelled): `naming_series`* (select), `stock_entry_type`* (link→Stock Entry Type), `company`* (link→Company), `items`* (table→Stock Entry Detail), `outgoing_stock_entry` (link→Stock Entry), `source_stock_entry` (link→Stock Entry), `work_order` (link→Work Order), `purchase_order` (link→Purchase Order), `subcontracting_order` (link→Subcontracting Order), `delivery_note_no` (link→Delivery Note), `sales_invoice_no` (link→Sales Invoice), `purchase_receipt_no` (link→Purchase Receipt), `posting_date` (date), `posting_time` (time), `set_posting_time` (check), `inspection_required` (check), `from_bom` (check), `bom_no` (link→BOM), `fg_completed_qty` (float), `use_multi_level_bom` (check), `from_warehouse` (link→Warehouse), `source_warehouse_address` (link→Address), `source_address_display` (text editor), `to_warehouse` (link→Warehouse), `target_warehouse_address` (link→Address), `target_address_display` (text editor), `scan_barcode` (data), `total_incoming_value` (currency) … 26 more
(`*` = required.)


## `/api/v1/routes`: Route

- ERP: `stock.route` · ERPNext: none (not in ERPNext core)
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `packageTypeSelectable` | boolean |  |  |
| `productCategSelectable` | boolean |  |  |
| `productSelectable` | boolean |  |  |
| `saleSelectable` | boolean |  |  |
| `shippingSelectable` | boolean |  |  |
| `suppliedWhId` | ref |  | `stock.warehouse` |
| `supplierWhId` | ref |  | `stock.warehouse` |
| `warehouseSelectable` | boolean |  |  |
| `categIds` | refs |  | `product.category` |
| `productIds` | refs |  | `product.template` |
| `ruleIds` | list |  | `stock.rule` |
| `warehouseIds` | refs |  | `stock.warehouse` |


## `/api/v1/putaway-rules`: Putaway rule

- ERP: `stock.putaway.rule` · ERPNext: `Putaway Rule`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `locationInId` | ref | yes | `stock.location` |
| `locationOutId` | ref | yes | `stock.location` |
| `active` | boolean |  |  |
| `categoryId` | ref |  | `product.category` |
| `productId` | ref |  | `product.product` |
| `storageCategoryId` | ref |  | `stock.storage.category` |
| `sublocation` | enum |  | no, last_used, closest_location |
| `packageTypeIds` | refs |  | `stock.package.type` |

**ERPNext `Putaway Rule`**: `item_code`* (link→Item), `warehouse`* (link→Warehouse), `capacity`* (float), `company`* (link→Company), `item_name` (data), `stock_uom` (link→UOM), `priority` (int), `disable` (check), `uom` (link→UOM), `stock_capacity` (float), `conversion_factor` (float)
(`*` = required.)


## `/api/v1/package-types`: Package type

- ERP: `stock.package.type` · ERPNext: `Shipment Parcel Template`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `packageUse` | enum | yes | disposable, reusable |
| `barcode` | text |  |  |
| `baseWeight` | decimal |  |  |
| `height` | decimal |  |  |
| `maxWeight` | decimal |  |  |
| `packageCarrierType` | enum |  | none |
| `packagingLength` | decimal |  |  |
| `shipperPackageCode` | text |  |  |
| `width` | decimal |  |  |
| `routeIds` | refs |  | `stock.route` |
| `storageCategoryCapacityIds` | list |  | `stock.storage.category.capacity` |

**ERPNext `Shipment Parcel Template`**: `length`* (float), `width`* (float), `height`* (float), `weight`* (float), `parcel_template_name`* (data)
(`*` = required.)


## `/api/v1/landed-costs`: Landed cost

- ERP: `stock.landed.cost` · ERPNext: `Landed Cost Voucher`
- Meloo today: app built; API planned

- Actions: `POST /api/v1/landed-costs/{id}/apply`


_ERP model not exposed in the demo user's menus; design from ERPNext below and the app's own needs._

**ERPNext `Landed Cost Voucher`** (submittable: draft → submitted → cancelled): `naming_series`* (select), `company`* (link→Company), `purchase_receipts`* (table→Landed Cost Purchase Receipt), `items`* (table→Landed Cost Item), `taxes`* (table→Landed Cost Taxes and Charges), `total_taxes_and_charges`* (currency), `distribute_charges_based_on`* (select), `posting_date`* (date), `amended_from` (link→Landed Cost Voucher), `vendor_invoices` (table→Landed Cost Vendor Invoice), `total_vendor_invoices_cost` (currency)
(`*` = required.)


## `/api/v1/stock-counts`: Stock count

- ERP: `stock.quant` · ERPNext: `Stock Reconciliation`
- Meloo today: app built; API planned

- Actions: `POST /api/v1/stock-counts/{id}/apply`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `locationId` | ref | yes | `stock.location` |
| `productId` | ref | yes | `product.product` |
| `reservedQuantity` (read-only) | decimal | yes |  |
| `accountingDate` | date |  |  |
| `inventoryDate` | date |  |  |
| `inventoryQuantity` | decimal |  |  |
| `inventoryQuantitySet` | boolean |  |  |
| `lotId` | ref |  | `stock.lot` |
| `ownerId` | ref |  | `res.partner` |
| `packageId` | ref |  | `stock.package` |
| `ownerId` | ref |  | `res.users` |
| `inventoryDiffQuantity` (read-only) | decimal |  |  |
| `quantity` (read-only) | decimal |  |  |

**ERPNext `Stock Reconciliation`** (submittable: draft → submitted → cancelled): `naming_series`* (select), `company`* (link→Company), `purpose`* (select), `posting_date`* (date), `posting_time`* (time), `items`* (table→Stock Reconciliation Item), `set_posting_time` (check), `expense_account` (link→Account), `cost_center` (link→Cost Center), `difference_amount` (currency), `amended_from` (link→Stock Reconciliation), `scan_barcode` (data), `scan_mode` (check), `set_warehouse` (link→Warehouse), `last_scanned_warehouse` (data)
(`*` = required.)

