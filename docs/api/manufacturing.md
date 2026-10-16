# API: Manufacturing

Bills of materials, orders, work centres.

Conventions (paths, filters, paging, errors, actions, webhooks) are in [../12-api-spec.md](../12-api-spec.md). Every resource below lists the **ERP model** and **ERPNext document type** it corresponds to, the **fields** to expose (our camelCase name, type, required, what it points to), the **actions** that change state, and whether **Meloo has the app and the API today**. Field lists come from the live demo and the ERPNext source and are the starting point for each resource's schema; trim and rename in the module's own service, never copy their wording.

## `/api/v1/boms`: Bill of materials

- ERP: `mrp.bom` · ERPNext: `BOM`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/boms/{id}/explode`, `POST /api/v1/boms/{id}/cost`, `POST /api/v1/boms/{id}/archive`, `POST /api/v1/boms/{id}/duplicate`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `qty` | decimal | yes |  |
| `productTmplId` | ref | yes | `product.template` |
| `readyToProduce` | enum | yes | all_available, asap |
| `type` | enum | yes | normal, phantom |
| `uomId` | ref | yes | `uom.uom` |
| `active` | boolean |  |  |
| `allowOperationDependencies` | boolean |  |  |
| `batchSize` | decimal |  |  |
| `code` | text |  |  |
| `continuous` | boolean |  |  |
| `daysToPrepareMo` | integer |  |  |
| `enableBatchSize` | boolean |  |  |
| `extraCost` | money |  |  |
| `note` | html |  |  |
| `pickingTypeId` | ref |  | `stock.picking.type` |
| `produceDelay` | integer |  |  |
| `productId` | ref |  | `product.product` |
| `projectId` | ref |  | `project.project` |
| `bomLineIds` | list |  | `mrp.bom.line` |
| `byproductIds` | list |  | `mrp.bom.byproduct` |
| `operationIds` | list |  | `mrp.routing.workcenter` |

**Nested `lines` (mrp.bom.line)**

| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `bomId` | ref | yes | `mrp.bom` |
| `productId` | ref | yes | `product.product` |
| `qty` | decimal | yes |  |
| `uomId` | ref | yes | `uom.uom` |
| `costShare` | decimal |  |  |
| `operationId` | ref |  | `mrp.routing.workcenter` |
| `bomProductTemplateAttributeValueIds` | refs |  | `product.template.attribute.value` |
| `productTmplId` | ref |  | `product.template` |

**ERPNext `BOM`** (submittable: draft → submitted → cancelled): `item`* (link→Item), `quantity`* (float), `company`* (link→Company), `conversion_rate`* (float), `currency`* (link→Currency), `items`* (table→BOM Item), `item_name` (data), `uom` (link→UOM), `set_qty_based_on_percentage` (check), `is_active` (check), `is_default` (check), `with_operations` (check), `inspection_required` (check), `allow_alternative_item` (check), `quality_inspection_template` (link→Quality Inspection Template), `transfer_material_against` (select), `rm_cost_as_per` (select), `buying_price_list` (link→Price List), `routing` (link→Routing), `operations` (table→BOM Operation), `operating_cost` (currency), `raw_material_cost` (currency), `base_operating_cost` (currency), `base_raw_material_cost` (currency), `total_cost` (currency), `base_total_cost` (currency), `project` (link→Project), `amended_from` (link→BOM) … 26 more
(`*` = required.)


## `/api/v1/manufacturing-orders`: Manufacturing order

- ERP: `mrp.production` · ERPNext: `Work Order`
- Meloo today: app not built; API planned

- States (`state`): draft → confirmed → progress → to_close → done → cancel

- Actions: `POST /api/v1/manufacturing-orders/{id}/confirm`, `POST /api/v1/manufacturing-orders/{id}/plan`, `POST /api/v1/manufacturing-orders/{id}/unplan`, `POST /api/v1/manufacturing-orders/{id}/start`, `POST /api/v1/manufacturing-orders/{id}/produce`, `POST /api/v1/manufacturing-orders/{id}/mark-done`, `POST /api/v1/manufacturing-orders/{id}/cancel`, `POST /api/v1/manufacturing-orders/{id}/unbuild`, `POST /api/v1/manufacturing-orders/{id}/scrap`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `dateStart` | datetime | yes |  |
| `toLocationId` | ref | yes | `stock.location` |
| `fromLocationId` | ref | yes | `stock.location` |
| `pickingTypeId` | ref | yes | `stock.picking.type` |
| `productId` | ref | yes | `product.product` |
| `qty` | decimal | yes |  |
| `uomId` | ref | yes | `uom.uom` |
| `allowWorkorderDependencies` | boolean |  |  |
| `backorderSequence` | integer |  |  |
| `bomId` | ref |  | `mrp.bom` |
| `dateDeadline` | datetime |  |  |
| `extraCost` | decimal |  |  |
| `forecastedLocationId` | ref |  | `stock.location` |
| `note` | html |  |  |
| `orderpointId` | ref |  | `stock.warehouse.orderpoint` |
| `origin` | text |  |  |
| `previousDateStart` | datetime |  |  |
| `priority` | enum |  | 0, 1 |
| `productDescriptionVariants` | text |  |  |
| `productionGroupId` | ref |  | `mrp.production.group` |
| `projectId` | ref |  | `project.project` |
| `propagateCancel` | boolean |  |  |
| `qtyProducing` | decimal |  |  |
| `saleLineId` | ref |  | `sale.order.line` |
| `ownerId` | ref |  | `res.users` |
| `allMoveIds` | list |  | `stock.move` |
| `allMoveRawIds` | list |  | `stock.move` |
| `checkIds` | list |  | `quality.check` |
| `lotProducingIds` | refs |  | `stock.lot` |
| `moveDestIds` | list |  | `stock.move` |
| `moveFinishedIds` | list |  | `stock.move` |
| `moveRawIds` | list |  | `stock.move` |
| `neverProductTemplateAttributeValueIds` | refs |  | `product.template.attribute.value` |
| `packageHistoryIds` | list |  | `stock.package.history` |
| `referenceIds` | refs |  | `stock.reference` |
| `unbuildIds` | list |  | `mrp.unbuild` |
| `wipMoveIds` | refs |  | `account.move` |
| `workorderIds` | list |  | `mrp.workorder` |
| `duration` (read-only) | decimal |  |  |
| `durationExpected` (read-only) | decimal |  |  |
| `name` (read-only) | text |  |  |
| `qty` (read-only) | decimal |  |  |
| `productionLocationId` (read-only) | ref |  | `stock.location` |
| `reservationState` (read-only) | enum |  | confirmed, assigned, waiting |
| `state` (read-only) | enum |  | draft, confirmed, progress, to_close, done, cancel |

**ERPNext `Work Order`** (submittable: draft → submitted → cancelled): `naming_series`* (select), `status`* (select), `production_item`* (link→Item), `bom_no`* (link→BOM), `company`* (link→Company), `qty`* (float), `planned_start_date`* (datetime), `item_name` (data), `allow_alternative_item` (check), `use_multi_level_bom` (check), `skip_transfer` (check), `material_transferred_for_manufacturing` (float), `produced_qty` (float), `sales_order` (link→Sales Order), `project` (link→Project), `from_wip_warehouse` (check), `wip_warehouse` (link→Warehouse), `fg_warehouse` (link→Warehouse), `scrap_warehouse` (link→Warehouse), `required_items` (table→Work Order Item), `actual_start_date` (datetime), `planned_end_date` (datetime), `actual_end_date` (datetime), `expected_delivery_date` (date), `transfer_material_against` (select), `operations` (table→Work Order Operation), `planned_operating_cost` (currency), `actual_operating_cost` (currency) … 24 more
(`*` = required.)


## `/api/v1/work-orders`: Work order

- ERP: `mrp.workorder` · ERPNext: `Job Card`
- Meloo today: app not built; API planned

- States (`state`): blocked → ready → progress → done → cancel

- Actions: `POST /api/v1/work-orders/{id}/start`, `POST /api/v1/work-orders/{id}/pause`, `POST /api/v1/work-orders/{id}/finish`, `POST /api/v1/work-orders/{id}/block`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `workcenterId` | ref | yes | `mrp.workcenter` |
| `productionId` (read-only) | ref | yes | `mrp.production` |
| `allowProducingQuantityChange` | boolean |  |  |
| `costMode` | enum |  | actual, estimated |
| `costsHour` | decimal |  |  |
| `currentQualityCheckId` | ref |  | `quality.check` |
| `dateFinished` | datetime |  |  |
| `dateStart` | datetime |  |  |
| `duration` | decimal |  |  |
| `durationExpected` | decimal |  |  |
| `employeeCostsHour` | decimal |  |  |
| `leaveId` | ref |  | `resource.calendar.leaves` |
| `operationId` | ref |  | `mrp.routing.workcenter` |
| `qtyProduced` | decimal |  |  |
| `qtyReportedFromPreviousWo` | decimal |  |  |
| `worksheetPage` | integer |  |  |
| `blockedByWorkorderIds` | refs |  | `mrp.workorder` |
| `checkIds` | list |  | `quality.check` |
| `employeeAnalyticAccountLineIds` | refs |  | `account.analytic.line` |
| `employeeIds` | refs |  | `hr.employee` |
| `moAnalyticAccountLineIds` | refs |  | `account.analytic.line` |
| `moveFinishedIds` | list |  | `stock.move` |
| `moveRawIds` | list |  | `stock.move` |
| `neededByWorkorderIds` | refs |  | `mrp.workorder` |
| `qualityAlertIds` | list |  | `quality.alert` |
| `timeIds` | list |  | `mrp.workcenter.productivity` |
| `wcAnalyticAccountLineIds` | refs |  | `account.analytic.line` |
| `cost` (read-only) | decimal |  |  |
| `durationPercent` (read-only) | integer |  |  |
| `durationUnit` (read-only) | decimal |  |  |
| `productionAvailability` (read-only) | enum |  | confirmed, assigned, waiting |
| `state` (read-only) | enum |  | blocked, ready, progress, done, cancel |

**ERPNext `Job Card`** (submittable: draft → submitted → cancelled): `work_order`* (link→Work Order), `workstation`* (link→Workstation), `operation`* (link→Operation), `company`* (link→Company), `naming_series`* (select), `bom_no` (link→BOM), `posting_date` (date), `for_quantity` (float), `stock_uom` (link→UOM), `wip_warehouse` (link→Warehouse), `time_logs` (table→Job Card Time Log), `total_completed_qty` (float), `total_time_in_mins` (float), `items` (table→Job Card Item), `transferred_qty` (float), `requested_qty` (float), `project` (link→Project), `remarks` (small text), `status` (select), `amended_from` (link→Job Card), `production_item` (link→Item), `item_name` (read only), `sequence_id` (int), `quality_inspection` (link→Quality Inspection), `sub_operations` (table→Job Card Operation), `hour_rate` (currency), `is_corrective_job_card` (check), `for_job_card` (link→Job Card) … 24 more
(`*` = required.)


## `/api/v1/work-centers`: Work centre

- ERP: `mrp.workcenter` · ERPNext: `Workstation`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `active` | boolean |  |  |
| `barcode` | text |  |  |
| `code` | text |  |  |
| `costsHour` | decimal |  |  |
| `employeeCostsHour` | money |  |  |
| `expenseAccountId` | ref |  | `account.account` |
| `name` | text |  |  |
| `note` | html |  |  |
| `oeeTarget` | decimal |  |  |
| `resourceCalendarId` | ref |  | `resource.calendar` |
| `timeEfficiency` | decimal |  |  |
| `timeStart` | decimal |  |  |
| `timeStop` | decimal |  |  |
| `alternativeWorkcenterIds` | refs |  | `mrp.workcenter` |
| `capacityIds` | list |  | `mrp.workcenter.capacity` |
| `employeeIds` | refs |  | `hr.employee` |
| `orderIds` | list |  | `mrp.workorder` |
| `routingLineIds` | list |  | `mrp.routing.workcenter` |
| `tagIds` | refs |  | `mrp.workcenter.tag` |
| `timeIds` | list |  | `mrp.workcenter.productivity` |
| `workingState` (read-only) | enum |  | normal, blocked, done |

**ERPNext `Workstation`**: `workstation_name`* (data), `production_capacity`* (int), `description` (text), `hour_rate` (currency), `working_hours` (table→Workstation Working Hour), `holiday_list` (link→Holiday List), `workstation_type` (link→Workstation Type), `plant_floor` (link→Plant Floor), `status` (select), `warehouse` (link→Warehouse), `total_working_hours` (float), `disabled` (check), `workstation_costs` (table→Workstation Cost)
(`*` = required.)


## `/api/v1/operations`: Operation

- ERP: `mrp.routing.workcenter` · ERPNext: `Operation`, `Routing`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `bomId` | ref | yes | `mrp.bom` |
| `name` | text | yes |  |
| `workcenterId` | ref | yes | `mrp.workcenter` |
| `active` | boolean |  |  |
| `costMode` | enum |  | actual, estimated |
| `employeeRatio` | decimal |  |  |
| `timeCycleManual` | decimal |  |  |
| `timeMode` | enum |  | manual, auto |
| `timeModeBatch` | integer |  |  |
| `blockedByOperationIds` | refs |  | `mrp.routing.workcenter` |
| `bomProductTemplateAttributeValueIds` | refs |  | `product.template.attribute.value` |
| `neededByOperationIds` | refs |  | `mrp.routing.workcenter` |
| `qualityPointIds` | list |  | `quality.point` |
| `workorderIds` | list |  | `mrp.workorder` |

**ERPNext `Operation`**: `workstation` (link→Workstation), `description` (text), `work_instruction` (text editor), `sub_operations` (table→Sub Operation), `total_operation_time` (float), `batch_size` (int), `create_job_card_based_on_batch_size` (check), `is_corrective_operation` (check), `quality_inspection_template` (link→Quality Inspection Template)
(`*` = required.)

**ERPNext `Routing`**: `routing_name` (data), `disabled` (check), `operations` (table→BOM Operation)
(`*` = required.)


## `/api/v1/unbuild-orders`: Unbuild order

- ERP: `mrp.unbuild` · ERPNext: `Stock Entry`
- Meloo today: app not built; API planned

- States (`state`): draft → done

- Actions: `POST /api/v1/unbuild-orders/{id}/validate`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `toLocationId` | ref | yes | `stock.location` |
| `locationId` | ref | yes | `stock.location` |
| `productId` | ref | yes | `product.product` |
| `qty` | decimal | yes |  |
| `uomId` | ref | yes | `uom.uom` |
| `moId` | ref |  | `mrp.production` |
| `state` | enum |  | draft, done |
| `lotIds` | refs |  | `stock.lot` |
| `bomId` (read-only) | ref |  | `mrp.bom` |
| `name` (read-only) | text |  |  |

**ERPNext `Stock Entry`** (submittable: draft → submitted → cancelled): `naming_series`* (select), `stock_entry_type`* (link→Stock Entry Type), `company`* (link→Company), `items`* (table→Stock Entry Detail), `outgoing_stock_entry` (link→Stock Entry), `source_stock_entry` (link→Stock Entry), `work_order` (link→Work Order), `purchase_order` (link→Purchase Order), `subcontracting_order` (link→Subcontracting Order), `delivery_note_no` (link→Delivery Note), `sales_invoice_no` (link→Sales Invoice), `purchase_receipt_no` (link→Purchase Receipt), `posting_date` (date), `posting_time` (time), `set_posting_time` (check), `inspection_required` (check), `from_bom` (check), `bom_no` (link→BOM), `fg_completed_qty` (float), `use_multi_level_bom` (check), `from_warehouse` (link→Warehouse), `source_warehouse_address` (link→Address), `source_address_display` (text editor), `to_warehouse` (link→Warehouse), `target_warehouse_address` (link→Address), `target_address_display` (text editor), `scan_barcode` (data), `total_incoming_value` (currency) … 26 more
(`*` = required.)

