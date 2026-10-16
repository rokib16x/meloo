# Features: Point of Sale

Every switch and option the reference systems offer for this area, as a build checklist. The first list is read from the ERP demo's settings screen (each entry is a feature a company can turn on, with its one-line explanation); the second list, where there is one, is the ERPNext settings document. Tick an item when Meloo has it, tested. Names and one-line descriptions are the reference systems' own labels, kept so each item can be traced to its source; write the screen text in Meloo's own words when you build it. The mapping to API resources is in [../api/](../api/README.md).

Legend: `[ ]` not built, `[~]` partly, `[x]` built. Marks in the apps Meloo already has were pre-filled by matching names against what is built; confirm each one when you pick it up.


## Point of Sale

- [x] **Is a Bar/Restaurant**
- [ ] **Take out / Delivery / Members**: Define presets to manage taxes & prices for dine in, take out, members...
- [ ] **Floors & Tables Map**: Design floors and assign orders to tables

## Mobile self-order & Kiosk

- [ ] **QR menu & Kiosk activation**: Let your customers order using their mobile or a kiosk.
- [ ] **Splash screens**: Personalize your splash screen by adding one or multiple media items to create a slideshow
- [ ] **Language**: Available interface languages
- [ ] **Background**: Personalize the Interface

## Payment

- [ ] **Payment Methods**: Payment methods available
- [ ] **Automatically validate order**: Automatically validates orders paid with a payment terminal.
- [ ] **Total Rounding**: Define the smallest coinage of the currency used to pay by cash
- [ ] **Fast Payment Validation**: Shortcut to skip payment screen
- [ ] **Set Maximum Difference**: Set a maximum difference allowed between the expected and counted money during the closing of the session
- [~] **Tips**: Accept customer tips or convert their change to a tip

## PoS Interface

- [ ] **Log in with Employees**: Allow to log and switch between selected Employees
- [ ] **Large Scrollbars**: Improve navigation for imprecise industrial touchscreens
- [ ] **Share Open Orders**: Allow to access each other's active orders
- [ ] **Hide pictures in POS**: Self-ordering interfaces are not impacted.
- [ ] **Online Booking**: Online reservation for Point of Sale
- [ ] **Group products by categories**: Display products grouped by categories.
- [ ] **Default Screen**: Select the table first or after registering the order

## Product & PoS categories

- [ ] **Restrict Categories**: Pick which product PoS categories are available
- [ ] **Show margins & costs**: Show margins & costs on product information
- [ ] **Nomenclature**
- [x] **Variants**: Sell variants of a product using attributes (size, color, etc.)

## Accounting

- [ ] **Closing Mode**: Accounting settings for PoS
- [ ] **Default Sale Tax**
- [ ] **Default Customer**
- [ ] **Flexible Taxes**: Use fiscal positions to get different taxes by order
- [ ] **Default Journals**: Default journals for orders and invoices
- [ ] **Closing Entry by product**: Display the breakdown of sales lines by product in the automatically generated closing entry.
- [ ] **AvaTax PoS Integration**: Use automatic taxes mapping with Avatax
- [ ] **Download Invoice**: The invoice will be downloaded on your device whenever you invoice an order

## Sales

- [ ] **Sales Team**: Sales are reported to the following sales team
- [ ] **Down Payment Product**: This product will be applied when down payment is made
- [ ] **Default Sale Product**: This product will be applied on description only Sale order lines.

## Pricing

- [x] **Flexible Pricelists**: Set multiple prices per product, automated discounts, etc.
- [ ] **Price Control**: Restrict price modification to managers
- [ ] **Product Prices**: Product prices on receipts
- [x] **Line Discounts**: Allow cashiers to set a discount per line
- [x] **Global Discounts**: Adds a button to set a global discount
- [ ] **Pricer**: Display and update your products information through electronic price tags
- [x] **Promotions, Coupons, Gift Card & Loyalty Program**: Manage promotion that will grant customers discounts or gifts
- [ ] **Product Reference Price**: Add a reference price per UoM on products (e.g $/kg), in addition to the sale price

## Bills & Receipts

- [ ] **Custom Header & Footer**: Add a custom message to header and footer
- [x] **Automatic Receipt Printing**: Print receipts automatically once the payment is registered
- [ ] **SMS Enabled**: Send Text receipt Using sms
- [ ] **Self-service invoicing**: Print information on the receipt to allow the customer to easily access the invoice anytime, from the ERP's portal.
- [x] **Gift Receipt**: Print gift ticket without prices. Can be used for gifts.
- [x] **Early Receipt Printing**: Allow to print receipt before payment
- [ ] **Customise info**: Fill in if your shop has different info from your company

## Food Delivery Connector

- [ ] **UrbanPiper**: Manage your online orders with UrbanPiper.

## Fiscalization

- [ ] **Austria Fiskaly**: Configure Fiskaly credentials required for Austrian RKSV fiscalization

## Payment Terminals

- [ ] **Adyen**: Accept payments with an Adyen payment terminal
- [ ] **Stripe**: Accept payments with a Stripe payment terminal
- [ ] **Viva.com**: Accept payments with Viva.com on a terminal or tap on phone
- [ ] **Razorpay**: Accept payments with a Razorpay payment terminal
- [ ] **Mercado Pago**: Accept payments with Mercado Pago on a terminal
- [ ] **Pine Labs**: Accept payments with a Pine Labs payment terminal
- [ ] **QFPay**: Accept payments with a QFPay payment terminal
- [ ] **DPO Pay**: Accept payments with a DPO Pay payment terminal
- [ ] **Tyro**: Accept payments with a Tyro payment terminal

## Connected Devices

- [x] **Customer Display**: Set the background image of your customer display
- [x] **Receipt Printers**: Connect printers to your PoS
- [ ] **USB Scale**: Connect a compatible scale directly via USB to this device

## Preparation

- [ ] **Internal Notes**: Add internal notes on order lines for the kitchen
- [ ] **Preparation Printers**: Connect preparation printers to your PoS
- [ ] **Show items on fired course ticket**: Include the products when printing a fired course ticket
- [ ] **Automatic course allocation**: Assign categories to default course

## Inventory

- [ ] **Operation Type**: Used to record product pickings. Products are consumed from its default source location.
- [ ] **Allow Ship Later**: Sell products and deliver them later.
- [ ] **Inventory Management**: Update quantities in stock
