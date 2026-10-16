# Features: Inventory

Every switch and option the reference systems offer for this area, as a build checklist. The first list is read from the ERP demo's settings screen (each entry is a feature a company can turn on, with its one-line explanation); the second list, where there is one, is the ERPNext settings document. Tick an item when Meloo has it, tested. Names and one-line descriptions are the reference systems' own labels, kept so each item can be traced to its source; write the screen text in Meloo's own words when you build it. The mapping to API resources is in [../api/](../api/README.md).

Legend: `[ ]` not built, `[~]` partly, `[x]` built. Marks in the apps Meloo already has were pre-filled by matching names against what is built; confirm each one when you pick it up.


## Operations

- [ ] **Packages**: Put your products in packs (e.g. parcels, boxes) and track them
- [ ] **Batch, Wave & Cluster Transfers**: Optimize your transfers by grouping operations together and assigning jobs to workers
- [ ] **Partner-Specific Instructions**: Display instructions tailored to the customer or vendor on stock operations.
- [ ] **Picking Policy**: When to start shipping
- [ ] **Quality**: Add quality checks to your transfer operations
- [ ] **Annual Inventory Date**: By default, next physical inventory will be scheduled at this date
- [ ] **Allow Spontaneous Returns**: Allow users to return products

## Barcode

- [~] **Barcode Scanner**: Process operations faster with barcodes
- [~] **Stock Barcode Database**
- [~] **Mute Barcode application sounds**: Disable sound effect while scanning a barcode.
- [ ] **Max time between each key**: Set the maximum delay between each key in ms (100 ms by default.)

## Shipping

- [ ] **Delivery Methods**: Compute shipping costs
- [ ] **Transport Management**: Organize deliveries by dock, assign drivers and vehicles, and print consignment notes.
- [ ] **Confirmation Email**: Send an automatic confirmation email when Delivery Orders are done
- [ ] **Text Confirmation**: Send an automatic confirmation Text Message when Delivery Orders are done
- [ ] **Signature**: Require a signature on your delivery orders

## Products

- [x] **Variants**: Set product attributes (e.g. color, size) to manage variants
- [x] **Units of Measure & Packagings**: Sell and purchase products in different units of measure or packagings

## Traceability

- [x] **Lots & Serial Numbers**: Get a full traceability from vendors to customers
- [x] **Expiration Dates**: Set expiration dates on lots & serial numbers
- [x] **Display Lots & Serial Numbers on Delivery Slips**: Lots & Serial numbers will appear on the delivery slip
- [ ] **Consignment**: Set owner on stored products

## Valuation

- [x] **Landed Costs**: Add additional cost (transport, customs, ...) in the value of the product.
- [x] **Display Lots & Serial Numbers on Invoices**: Lots & Serial numbers will appear on the invoice

## Warehouse

- [x] **Storage Locations**: Track product location in your warehouse
- [ ] **Multi-Step Routes**: Use your own routes

## Advanced Scheduling

- [ ] **Replenishment Horizon**: Configure your horizon to trigger reordering rules earlier to get a head start on replenishment and avoid delays, or trigger it just-in-time ('0 days') to avoid overstocking.
- [ ] **Security Lead Time for Sales**: Schedule deliveries earlier to avoid delays
- [ ] **Days to Purchase**: Days needed to confirm a PO

## Logistics

- [ ] **Dropshipping**: Request your vendors to deliver to your customers
- [ ] **Replenish on Order (MTO)**: Allow Make to Order, or automate PO, when a product is sold and get direct links between documents.

## From ERPNext `stock_settings`


### General

- [ ] **Item Naming By** (select)
- [ ] **Default Item Group** (link)
- [ ] **Default Stock UOM** (link)
- [ ] **Default Valuation Method** (select)
- [ ] **Over Delivery/Receipt Allowance (%)** (float): The percentage you are allowed to receive or deliver more against the quantity ordered. For example, if you have ordered 100 units, and your Allowance is 10%, then you are allowed to receive 110 units.
- [ ] **Action if Quality Inspection is not submitted** (select)
- [ ] **Show barcode field in stock transactions** (check)
- [ ] **Convert Item description to clean HTML in transactions** (check)

### Serial Item settings

- [ ] **Auto insert Item Price if missing** (check)
- [ ] **Allow negative stock** (check): This can be enabled at specific Item level as well

### Auto Material Request

- [ ] **Raise Material Request when stock reaches re-order level** (check): This option is useful if you want to ensure a constant supply of raw materials/products and avoid shortage. A Material Request will be raised automatically when stock reached the re-order level defined in the Item form.
- [ ] **Notify by email on creation of automatic Material Request** (check): An email will be sent to notify the User with the role 'Purchase Manager' when an automatic Material Request is created.
- [ ] **Stock frozen up to** (date): No stock transactions can be created or modified before this date.
- [ ] **Freeze stocks older than (days)** (int): Stock transactions that are older than the mentioned days cannot be modified.
- [ ] **Role allowed to edit frozen stock** (link): The users with this Role are allowed to create/modify a stock transaction, even though the transaction is frozen.
- [ ] **Have default Naming Series for Batch ID?** (check): This will be applied if no naming series is configured in Item master
- [ ] **Naming Series Prefix** (data)
- [ ] **Role allowed to create/edit back-dated transactions** (link): If mentioned, the system will allow only the users with this Role to create or modify any stock transaction earlier than the latest stock transaction for a specific item and warehouse. If set as blank, it allows all users to create/edit back-dated transactions.

### Control Historical Stock Transactions

- [ ] **Disable Serial No and Batch selector** (check): If enabled, users must enter Serial No. / Batch data manually instead of using the selector dialog.
- [ ] **Role Allowed to Over Deliver/Receive** (link): Users with this role are allowed to over deliver/receive against orders above the allowance percentage

### Quantity Tolerance

- [ ] **Action if Quality Inspection is rejected** (select)
- [ ] **Over Transfer Allowance (%)** (float): The percentage you are allowed to transfer more against the quantity ordered. For example, if you have ordered 100 units, and your Allowance is 10%, then you are allowed transfer 110 units.
- [ ] **Update existing Price List Rate** (check)

### Stock Reservation

- [ ] **Enable stock reservation** (check): Allows to keep aside a specific quantity of inventory for a particular order.
- [ ] **Allow partial reservation** (check): Partial stock can be reserved. For example, If you have a Sales Order of 100 units and the Available Stock is 90 units then a Stock Reservation Entry will be created for 90 units.
- [ ] **Pick Serial / Batch Based On** (select)
- [ ] **Auto create Serial and Batch Bundle for outward** (check)
- [ ] **Auto reserve Serial and Batch Nos** (check): Serial and Batch Nos will be auto-reserved based on <b>Pick Serial / Batch Based On</b>

### UOM Defaults

- [ ] **Allow to edit stock UOM qty for Sales documents** (check)
- [ ] **Allow to edit stock UOM qty for Purchase documents** (check)
- [ ] **Allow to edit stock UOM qty for Stock Entry** (check)
- [ ] **Auto reserve Stock for Sales Order on Purchase** (check): Stock will be reserved on submission of <b>Purchase Receipt</b> created against Material Request for Sales Order.
- [ ] **Use Serial / Batch fields** (check): On submission of the stock transaction, system will auto create the Serial and Batch Bundle based on the Serial No / Batch fields.
- [ ] **Do not update Serial / Batch on creation of auto bundle** (check): If enabled, do not update serial / batch values in the stock transactions on creation of auto Serial / Batch Bundle.
- [ ] **Allow internal transfers at user-defined rate** (check): If enabled, the item rate won't adjust to the valuation rate during internal transfers, but accounting will still use the valuation rate. This will allow the user to specify a different rate for printing or taxation purposes.
- [ ] **Do not use Batch-wise Valuation** (check): If enabled, the system will use the moving average valuation method to calculate the valuation rate for the batched items and will not consider the individual batch-wise incoming rate.
- [ ] **Over Picking Allowance (%)** (percent): The percentage you are allowed to pick more items in the pick list than the ordered quantity.
- [ ] **Allow existing Serial No to be Manufactured/Received again** (check)
- [ ] **Auto reserve stock** (check): Upon submission of the Sales Order, Work Order, or Production Plan, the system will automatically reserve the stock.
- [ ] **Set Serial and Batch Bundle Naming Based on Naming Series** (check)

### Batch Item settings

- [ ] **Allow UOM with conversion rate defined in Item** (check): If enabled, the system will allow selecting UOMs in sales and purchase transactions only if the conversion rate is set in the item master.

### Quality

- [ ] **Allow to make Quality Inspection after Purchase / Delivery** (check)
- [ ] **Update Price List based on** (select)
- [ ] **Validate Material Transfer warehouses** (check): If enabled, the source and target warehouse in the Material Transfer Stock Entry must be different else an error will be thrown. If inventory dimensions are present, same source and target warehouse can be allowed but atleast any one of the inventory dimension fields must be different.
- [ ] **Allow negative stock for Batch** (check): If enabled, the system will allow negative stock entries for the batch. But, this may lead to incorrect valuation rates, so it is recommended to avoid using this option. The system will permit negative stock only when it is caused by backdated entries and will validate and block negative stock in all other cases.
- [ ] **Activate Serial / Batch No for Item** (check)

### Display & Data Formatting

- [ ] **Naming Series options** (small text)

### Serial and Batch Bundle

- [ ] **Naming Series options** (small text)
- [ ] **Use Inline Serial / Batch Editor** (check): Show an inline editable table for serial numbers / batches on the item row instead of the dialog
- [ ] **Auto Map Raw Materials to Finished Goods** (check): On submit of a Manufacture / Repack entry, map the raw material serial / batch nos that were not mapped in draft to the finished goods, in order
