# Features: Purchase

Every switch and option the reference systems offer for this area, as a build checklist. The first list is read from the ERP demo's settings screen (each entry is a feature a company can turn on, with its one-line explanation); the second list, where there is one, is the ERPNext settings document. Tick an item when Meloo has it, tested. Names and one-line descriptions are the reference systems' own labels, kept so each item can be traced to its source; write the screen text in Meloo's own words when you build it. The mapping to API resources is in [../api/](../api/README.md).

Legend: `[ ]` not built, `[~]` partly, `[x]` built. Marks in the apps Meloo already has were pre-filled by matching names against what is built; confirm each one when you pick it up.


## Orders

- [ ] **Purchase Order Approval**: Request managers to approve orders above a minimum amount
- [~] **Lock Confirmed Orders**: Automatically lock confirmed orders to prevent editing
- [ ] **Warnings**: Get warnings in orders for products or vendors
- [ ] **Purchase Agreements**: Manage blanket orders and purchase templates
- [x] **Receipt Reminder**: Automatically remind the receipt date to your vendors
- [ ] **Purchase Alternative**: Link RFQs together and compare them.

## Invoicing

- [ ] **3-way matching: purchases, receptions and bills**: Make sure you only pay bills for which you received the goods you ordered

## Products

- [x] **Variants**: Purchase variants of a product using attributes (size, color, etc.)
- [ ] **Variant Grid Entry**: Add several variants to the purchase order from a grid
- [x] **Units of Measure & Packagings**: Sell and purchase products in different units of measure or packagings

## Logistics

- [ ] **Dropshipping**: Request your vendors to deliver to your customers
- [ ] **Replenish on Order (MTO)**: Allow Make to Order, or automate PO, when a product is sold and get direct links between documents.

## From ERPNext `buying_settings`


### General

- [ ] **Supplier Naming By** (select)
- [ ] **Default Supplier Group** (link)
- [ ] **Default Buying Price List** (link)
- [ ] **Is Purchase Order required for Purchase Invoice & Receipt creation?** (select)
- [ ] **Is Purchase Receipt required for Purchase Invoice creation?** (select)
- [ ] **Maintain same rate throughout the purchase  cycle** (check): Warn or stop if Item rate is changed in Purchase Invoice or Purchase Receipt generated from a Purchase Order.
- [ ] **Allow Item to be added multiple times in a transaction** (check)

### Subcontracting Settings

- [ ] **Backflush raw materials of subcontract based on** (select)
- [ ] **Over Transfer Allowance (%)** (float): Percentage you are allowed to transfer more against the quantity ordered. For example: If you have ordered 100 units. and your Allowance is 10% then you are allowed to transfer 110 units.
- [ ] **Action if same rate is not maintained** (select): Configure the action to stop the transaction or just warn if the same rate is not maintained.
- [ ] **Role allowed to override stop action** (link)
- [ ] **Bill for rejected quantity in Purchase Invoice** (check): If checked, the rejected quantity is billed anywhere in the purchase cycle.

### Transaction Settings

- [ ] **Disable last purchase rate** (check): Prevents the system from automatically using the rate from the last purchase transaction when creating new purchase orders or transactions.
- [ ] **Show pay button in Purchase Order portal** (check)
- [ ] **Set Landed Cost Based on Purchase Invoice Rate** (check): Users can enable the checkbox If they want to adjust the incoming rate (set using purchase receipt) based on the purchase invoice rate.
- [ ] **Use Transaction Date Exchange Rate** (check): While making a Purchase Receipt or Purchase Invoice from a Purchase Order, use the exchange rate on its posting date rather than inheriting it from the Purchase Order.
- [ ] **Blanket Order Allowance (%)** (float): Percentage you are allowed to order beyond the Blanket Order quantity.
- [ ] **Auto create Subcontracting Order** (check): Subcontracting Order (Draft) will be auto-created on submission of Purchase Order.
- [ ] **Auto create Purchase Receipt** (check): Purchase Receipt (Draft) will be auto-created on submission of Subcontracting Receipt.
- [ ] **How often should project be updated of Total Purchase Cost ?** (select)
- [ ] **Allow Purchase Order with Zero Quantity** (check): Allows users to submit Purchase Orders with zero quantity. Useful when rates are fixed but the quantities are not. Eg. Rate Contracts.
- [ ] **Allow Request for Quotation with Zero Quantity** (check): Allows users to submit Request for Quotations with zero quantity. Useful when rates are fixed but the quantities are not. Eg. Rate Contracts.
- [ ] **Allow Supplier Quotation with Zero Quantity** (check): Allows users to submit Supplier Quotations with zero quantity. Useful when rates are fixed but the quantities are not. Eg. Rate Contracts.
- [ ] **Set valuation rate for rejected Materials** (check): If enabled, the system will generate an accounting entry for material rejected anywhere in the purchase cycle.

### Request for Quotation

- [ ] **Fixed Outgoing Email Account** (link): If set, the system does not use the user's Email or the standard outgoing Email account for sending request for quotations.
- [ ] **Validate consumed quantity (as per BOM)** (check): Raw materials consumed qty will be validated based on FG BOM required qty
- [ ] **Allow negative rates for Items** (check)

### Document Naming

- [ ] **Naming Series options** (small text)
- [ ] **Over Order Allowance (%)** (float): The percentage by which you are allowed to order more on a Purchase Order than the quantity requested on the originating Material Request. For example, if the Material Request has 100 units and the allowance is 10%, you can order up to 110 units
