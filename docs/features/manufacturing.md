# Features: Manufacturing

Every switch and option the reference systems offer for this area, as a build checklist. The first list is read from the ERP demo's settings screen (each entry is a feature a company can turn on, with its one-line explanation); the second list, where there is one, is the ERPNext settings document. Tick an item when Meloo has it, tested. Names and one-line descriptions are the reference systems' own labels, kept so each item can be traced to its source; write the screen text in Meloo's own words when you build it. The mapping to API resources is in [../api/](../api/README.md).

Legend: `[ ]` not built, `[~]` partly, `[x]` built. Marks in the apps Meloo already has were pre-filled by matching names against what is built; confirm each one when you pick it up.


## Operations

- [ ] **Work Orders**: Process operations at specific work centers
- [ ] **Subcontracting**: Delegate part of the production process to subcontractors
- [ ] **Shop Floor**: Manage your manufacturing orders from the shop floor app
- [ ] **Timer**: Display timer on work order cards in the shop floor app
- [ ] **Barcode Scanner**: Process manufacturing orders from the barcode application
- [ ] **Quality**: Add quality checks to your work orders
- [ ] **Unlock Manufacturing Orders**: Allow manufacturing users to modify quantities to consume, without the need for prior approval
- [ ] **By-Products**: Produce residual products (A + B -> C + D)

## Planning

- [ ] **Master Production Schedule**: Plan manufacturing or purchase orders based on forecasts

## From ERPNext `manufacturing_settings`


### Capacity Planning

- [ ] **Allow Overtime** (check): Plan time logs outside Workstation working hours
- [ ] **Allow Production on Holidays** (check)
- [ ] **Capacity Planning For (Days)** (int): Plan operations X days in advance
- [ ] **Time Between Operations (Mins)** (int): Default: 10 mins
- [ ] **Overproduction Percentage For Sales Order** (percent)
- [ ] **Overproduction Percentage For Work Order** (percent)
- [ ] **Backflush Raw Materials Based On** (select)
- [ ] **Allow Continuous Material Consumption** (check): Allow material consumptions without immediately manufacturing finished goods against a Work Order
- [ ] **Update BOM Cost Automatically** (check): Update BOM cost automatically via scheduler, based on the latest Valuation Rate/Price List Rate/Last Purchase Rate of raw materials
- [ ] **Disable Capacity Planning** (check)

### Other Settings

- [ ] **Make Serial No / Batch from Work Order** (check): System will automatically create the serial numbers / batch for the Finished Good on submission of work order
- [ ] **Add Corrective Operation Cost in Finished Good Valuation** (check)

### Job Card and Capacity Planning

- [ ] **Allow Excess Material Transfer** (check): Allow transferring raw materials even after the Required Quantity is fulfilled
- [ ] **Get Raw Materials Cost from Consumption Entry** (check)

### BOM

- [ ] **Validate Components and Quantities Per BOM** (check)
- [ ] **Enforce Time Logs** (check): Enabling this checkbox will force each Job Card Time Log to have From Time and To Time

### Extra Material Transfer

- [ ] **Transfer Extra Raw Materials to WIP (%)** (percent): The user will be able to transfer additional materials from the store to the Work in Progress (WIP) warehouse.
- [ ] **Allow Editing of Items and Quantities in Work Order** (check): If enabled, the system will allow users to edit the raw materials and their quantities in the Work Order. The system will not reset the quantities as per the BOM, if the user has changed them.
- [ ] **Allow Alternative Finished Goods** (check): If enabled, the produced item of a Work Order can be converted into one of its alternative items (defined via Item Alternative) using the 'Change Finished Item' action. The conversion creates a Repack entry linked to the Work Order.
- [ ] **Set Operating Cost / Secondary Items From Sub-assemblies** (check): To include sub-assembly costs and secondary items in Finished Goods on a work order without using a job card, when the 'Use Multi-Level BOM' option is enabled.
