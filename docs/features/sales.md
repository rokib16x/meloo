# Features: Sales

Every switch and option the reference systems offer for this area, as a build checklist. The first list is read from the ERP demo's settings screen (each entry is a feature a company can turn on, with its one-line explanation); the second list, where there is one, is the ERPNext settings document. Tick an item when Meloo has it, tested. Names and one-line descriptions are the reference systems' own labels, kept so each item can be traced to its source; write the screen text in Meloo's own words when you build it. The mapping to API resources is in [../api/](../api/README.md).

Legend: `[ ]` not built, `[~]` partly, `[x]` built. Marks in the apps Meloo already has were pre-filled by matching names against what is built; confirm each one when you pick it up.


## Product Catalog

- [x] **Variants**: Sell variants of a product using attributes (size, color, etc.)
- [ ] **Variant Grid Entry**: Add several variants to an order from a grid
- [x] **Units of Measure & Packagings**: Sell and purchase products in different units of measure or packagings

## Pricing

- [x] **Discounts**: Grant discounts on sales order lines
- [x] **Promotions, Loyalty & Gift Card**: Manage Promotions, Coupons, Loyalty cards, Gift cards & eWallet
- [x] **Pricelists**: Set multiple prices per product, automated discounts, etc.

## Quotations & Orders

- [ ] **Mandatory Product**: Prevent selling without a linked product
- [~] **Online Signature**: Request customers to sign quotations to validate orders. The default can be changed per order or template.
- [ ] **Online Payment**: Request a payment to confirm orders, in full (100%) or partial. The default can be changed per order or template.
- [ ] **Default Quotation Validity**
- [ ] **Sale Warnings**: Get warnings in orders for products or customers
- [~] **PDF Quote builder**: Make your quote attractive by adding header pages, product descriptions and footer pages to your quote.
- [ ] **Line Numbers**: Display line numbers on Sales Orders.
- [ ] **Display Product Images**: Show product images on your PDF and online quotes.
- [~] **Lock Confirmed Sales**: No longer edit orders once confirmed
- [ ] **Pro Forma Invoice**: Allows you to send Pro Forma Invoice to your customers

## Shipping

- [ ] **Configure Delivery Methods**: Configure delivery methods or work with delivery providers using existing integrations.

## Invoicing

- [ ] **Invoicing Policy**: Quantities to invoice from sales orders
- [ ] **Automatic Invoicing**: Generate the invoice automatically when the online payment is confirmed
- [ ] **Commissions**: Manage Sales & teams targets and commissions
- [ ] **Services & Materials**: Use fixed-price and cost-based services and materials for re-invoicing
- [ ] **Consolidate subscriptions billing**: Consolidate all of a customer's subscriptions that are due to be billed on the same day onto a single invoice.
- [ ] **Payment failure reminder days**: Comma-separated list of days after the invoice date (e.g. 2,7,14) on which a reminder is sent when an automatic payment fails.
- [ ] **No-token payment reminder days**: Comma-separated list of day offsets relative to the next invoice date (e.g. 0,1,2,7,14,-2,-7,-14) on which a reminder is sent for subscriptions with no saved payment token.

## Connectors

- [ ] **Amazon Sync**: Import Amazon orders and sync deliveries
- [ ] **Gelato**: Place orders through Gelato's print-on-demand service
- [ ] **Shopee Sync**: Import Shopee orders and sync deliveries

## From ERPNext `selling_settings`


### General

- [ ] **Customer Naming By** (select)
- [ ] **Default Customer Group** (link)
- [ ] **Default Territory** (link)
- [ ] **Default Price List** (link)
- [ ] **Is Sales Order required to create Sales Invoice/Delivery Note?** (select)
- [ ] **Is Delivery Note required to create Sales Invoice?** (select)
- [ ] **Skip Delivery Note Creation for Service Items** (check): Non-stock items will not require a Delivery Note. Sales Orders will be marked as Completed once all stock items are delivered and the order is fully billed
- [ ] **How often should sales data be updated in Company/Project?** (select): The frequency at which project progress and company transaction details will be updated. Set it to daily or monthly if you post a lot of transactions.
- [ ] **Maintain same rate throughout sales cycle** (check): Warn or stop if Item rate is changed in Delivery Notes and Sales Invoices generated from a Sales Order.
- [ ] **Allow editing Price List rate in transactions** (check)
- [ ] **Allow same Item to be added multiple times in a transaction** (check)
- [ ] **Allow multiple Sales Orders against a customer's Purchase Order** (check)
- [ ] **Validate selling price for Item against purchase or valuation rate** (check): Enable this to block transactions where the selling price is less than the purchase or valuation rate
- [ ] **Hide Customer's Tax ID from sales transactions** (check): Most Customers have a unique Tax ID that is fetched into selling transactions. Enable this setting if you do not want Customer Tax IDs to appear in sales transactions.
- [ ] **Action if same rate is not maintained throughout sales cycle** (select)
- [ ] **Role allowed to override stop action** (link)

### Transaction Settings

- [ ] **Calculate Product Bundle price based on child Item's rates** (check): Enabling this will do the following: <ul style="padding-left:16px"> <li>Make the rate column of all Packed/Bundle Items tables editable.</li> <li>Calculate the prices of all <a href="/desk/product-bundle" rel="noopener noreferrer">Product Bundles</a> in the Items table, based on the prices of its child Items, specified in the Packed/Bundle Items table. </li> </ul> Note: If this is enabled, updating the rate of the Product Bundle in the Items table will not change its price. It will get reset to the price based on its Child Items on saving the doc.
- [ ] **Enable discount accounting for selling** (check): If enabled, additional ledger entries will be made for discounts in a separate Discount Account
- [ ] **Allow Sales Order creation for expired Quotation** (check): This allows creation of sales orders from quotations that have passed their expiration date, providing flexibility in processing orders despite outdated quotes.
- [ ] **Don't reserve Sales Order qty on sales return** (check): Prevents the automatic reservation of stock quantities from sales orders when processing sales returns.
- [ ] **Allow negative rates for Items** (check): Enable this option to permit the use of negative rates for items in sales transactions. This setting is useful for applying substantial discounts, processing refunds or returns, and handling special promotional pricing.
- [ ] **Blanket Order Allowance (%)** (float): Percentage you are allowed to sell beyond the Blanket Order quantity.
- [ ] **Enable cut-off date on creating bulk Delivery Notes** (check): When enabled, it adds a cutoff date filter to Delivery Notes created in bulk from Sales Orders. This allows you to process orders only with a transaction date up to the specified cutoff date, which is useful for period-end processing and batch fulfillment.

### Experimental

- [ ] **Allow Sales Order with zero quantity** (check)
- [ ] **Allow Quotation with zero quantity** (check)
- [ ] **Allow delivery of overproduced quantity** (check): If enabled, system will allow user to deliver the entire quantity of the finished goods produced against the Subcontracting Inward Order. If disabled, system will allow delivery of only the ordered quantity.

### Subcontracting Inward

- [ ] **Use prices from Default Price List as fallback** (check): If no Item Price is found for an item in the Price List set in the transaction, prices from the Default Price List will be fetched.
- [ ] **Use Legacy (Client side) Reactivity** (check)
- [ ] **Set incoming rate as zero for expired Batch** (check): If enabled, system will set incoming rate as zero for stand-alone credit notes with expired batch item.
- [ ] **Enable tracking sales commissions** (check): Manage sales partner's and sales team's commissions
- [ ] **Enable UTM** (check): Enable Urchin Tracking Module parameters in Quotation, Sales Order, Sales Invoice, POS Invoice, Lead, and Delivery Note.
- [ ] **Deliver secondary Items** (check): If enabled, the Secondary Items generated against a Finished Good will also be added in the Stock Entry when delivering that Finished Good.

### Proforma Invoice

- [ ] **Enable Proforma Invoice** (check): Allow issuing Proforma Invoices against a Sales Order.
- [ ] **Default Proforma Print Format** (link): Default print format used when generating a Proforma Invoice PDF.
- [ ] **Proforma Email Template** (link): Subject and message used when emailing a Proforma Invoice. The template gets the Proforma Invoice as doc, e.g. {{ doc.customer_name }}. Leave empty to send the default text.

### Blanket Orders

- [ ] **Naming Series options** (small text)
