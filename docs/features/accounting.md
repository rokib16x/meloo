# Features: Accounting

Every switch and option the reference systems offer for this area, as a build checklist. The first list is read from the ERP demo's settings screen (each entry is a feature a company can turn on, with its one-line explanation); the second list, where there is one, is the ERPNext settings document. Tick an item when Meloo has it, tested. Names and one-line descriptions are the reference systems' own labels, kept so each item can be traced to its source; write the screen text in Meloo's own words when you build it. The mapping to API resources is in [../api/](../api/README.md).

Legend: `[ ]` not built, `[~]` partly, `[x]` built. Marks in the apps Meloo already has were pre-filled by matching names against what is built; confirm each one when you pick it up.


## Initial Setup

- [ ] **Fiscal Localization**: Taxes, fiscal positions, chart of accounts & legal statements for your country
- [ ] **Accounting import**: Choose how you want to setup your CoA

## Taxes

- [ ] **Not Subject to VAT**: If you are not subject to VAT, you will have no sale taxes and only non deductible taxes activated
- [ ] **Default Taxes**: Default taxes applied when creating new products.
- [ ] **Tax Return Periodicity**: How often tax returns have to be made
- [ ] **Rounding Method**: How total tax amount is computed in orders and invoices
- [ ] **AvaTax**: Automatically compute US and Canadian tax rates.
- [ ] **EU Intra-community Distance Selling**: Apply VAT of the EU country to which goods and services are delivered.
- [ ] **Verify VAT Numbers**: Verify VAT numbers using the European VIES service
- [ ] **Cash Basis**: Allow to configure taxes using cash basis
- [ ] **Fiscal Country**: Domestic country of your accounting

## Currencies

- [ ] **Main Currency**: Main currency of your company
- [ ] **Automatic Currency Rates**: Update exchange rates automatically

## Customer Invoices

- [ ] **Snailmail**: Send invoices and payment reminders by post
- [ ] **Customer Addresses**: Select specific invoice and delivery addresses
- [ ] **Total Rounding**: Apply rounding to the total amount of a sales invoice.
- [ ] **Intrastat**: Collect information and produce statistics on the trade in goods in Europe with intrastat
- [ ] **Default Incoterm**: Default Incoterm of your company
- [x] **Sale Receipt**: Activate to create sale receipt
- [ ] **Default Terms & Conditions**: Add your terms & conditions at the bottom of invoices/orders/quotations
- [ ] **Sales Credit Limit**: Trigger alerts when creating Invoices and Sales Orders for Partners with a Total Receivable amount exceeding a limit. Set a value greater than 0.0 to activate a credit limit check
- [ ] **Total amount of invoice in words**: Display the total amount of an invoice in words
- [ ] **Taxes in company currency**: Taxes are also displayed in local currency on invoices
- [ ] **Authorized Signatory on invoice**: To enhance authenticity, add a signature to your invoices
- [ ] **Automatic Invoice Reminders**: Send reminders for invoices and customer statement

## Units & Packagings

- [x] **Units of Measure & Packagings**: Sell and purchase products in different units of measure or packagings

## Customer Payments

- [ ] **Pay Invoices Online**: Let your customers pay their invoices on your portal
- [x] **Batch Payments**: Group payments into a single batch to ease the reconciliation process
- [ ] **SEPA Direct Debit (SDD)**: Collect customer payments in one-click using Euro SEPA Service
- [ ] **SEPA QR Codes**: Add a QR-code to your invoices so that your customers can pay instantly with their mobile banking application.
- [ ] **Payment QR Codes**: Add a QR-code to your invoices so that your customers can pay instantly with their banking application.

## Vendor Bills

- [ ] **Auto-validate bills**: Propose to validate bills automatically when AI accuracy is right 3 times in a row for a vendor.

## Vendor Payments

- [ ] **Checks**: Print checks to pay your vendors
- [ ] **SEPA Credit Transfer / ISO20022**: Pay your bills in one-click using Euro SEPA Service / ISO20022
- [ ] **U.S. Direct Deposit (via Wise)**: Initiate payments in one-click using a Wise Business account

## Digitization

- [ ] **Document Digitization**: Digitize your PDF or scanned documents with OCR and Artificial Intelligence
- [ ] **Bank Statements**
- [ ] **Vendor Bills**
- [ ] **Customer Invoices**
- [ ] **Loans**
- [ ] ****
- [ ] **Single Invoice Line Per Tax**: Enable to get only one invoice line per tax

## Default Accounts

- [ ] **Exchange difference entries:**
- [ ] **Bank transactions and payments:**
- [ ] **Deferred expense entries:**
- [ ] **Deferred revenue entries:**
- [x] **Invoice line discounts:**
- [x] **Early payment discounts:**
- [ ] **Product Accounts:**
- [ ] **Sale Accruals:**
- [ ] **Purchase Accruals:**

## Inventory Valuation

- [ ] **Inventory Accounting**
- [ ] **Manufacturing**

## Bank & Cash

- [ ] **QIF Import**: Import your bank statements in QIF
- [ ] **Enable Auto Transfer**: Enable Auto Transfers

## Fiscal Periods

- [ ] **Fiscal Year**
- [ ] **Invoicing Switch Threshold**: All entries created by Invoicing before that date will be ignored in Accounting.
- [ ] **Fiscal Years**: Define fiscal years of more or less than one year

## Analytics

- [x] **Analytic Accounting**: Track costs & revenues by project, department, etc
- [x] **Budget Management**: Use budgets to compare actual with expected revenues and costs
- [ ] **Margin Analysis**: Monitor your product margins from invoices

## Reporting

- [ ] **Restrictive Audit Trail**: Log changes to posted journal entries immutably
- [ ] **Add totals below sections**: When ticked, totals and subtotals appear below the sections of the report
- [ ] **Negative amount display**: How negative amounts are displayed on financial reports.
- [ ] ****

## Storno Accounting

- [ ] **Storno accounting**: Use negative numbers to reverse original entries

## Accounting Firms mode

- [ ] **Quick encoding**: A new field 'Total (tax inc.)' to speed up and control the encoding by automating line creation with the right account and tax.
- [ ] **Document's sequence editable**: The document's sequence becomes editable on all documents.
- [ ] **Review data**: Review all the modification done by the user with right under bookkeeper.

## From ERPNext `accounts_settings`


### General

- [ ] **Determine Address Tax Category from** (select): Address used to determine Tax Category in transactions
- [ ] **Role allowed to bypass credit limit** (link)
- [ ] **Check Supplier invoice number uniqueness** (check): Enabling this ensures each Purchase Invoice has a unique value in Supplier Invoice No. field within a particular fiscal year
- [ ] **Make Payment via Journal Entry** (check)
- [ ] **Unlink Payment on cancellation of invoice** (check)
- [ ] **Unlink Advance Payment on cancellation of order** (check)
- [ ] **Book Asset Depreciation entry automatically** (check)
- [ ] **Automatically add Taxes and Charges from Item Tax Template** (check)

### Print Settings

- [ ] **Show inclusive tax in print** (check)
- [ ] **Show Payment Schedule in print** (check)

### Currency Exchange Settings

- [ ] **Allow Stale Exchange Rates** (check): System will use the latest saved Currency Exchange rate on or before the transaction date, however old it is. <br> Uncheck to ignore rates older than Stale Days and fetch a fresh rate from the exchange rate provider instead.
- [ ] **Stale Days** (int)
- [ ] **Automatically fetch Payment Terms from Order/Quotation** (check): Payment Terms from orders will be fetched into the invoices as is
- [ ] **Over Billing Allowance (%)** (currency): The percentage you are allowed to bill more against the amount ordered. For example, if the order value is $100 for an item and tolerance is set as 10%, then you are allowed to bill up to $110
- [ ] **Automatically process deferred Accounting entry** (check)

### Deferred Accounting Settings

- [ ] **Book deferred entries via Journal Entry** (check): If this is unchecked, direct GL entries will be created to book deferred revenue or expense
- [ ] **Submit Journal entries** (check): If this is unchecked Journal Entries will be saved in a Draft state and will have to be submitted manually
- [ ] **Book Deferred entries based on** (select): If "Months" is selected, a fixed amount will be booked as deferred revenue or expense for each month irrespective of the number of days in a month. It will be prorated if deferred revenue or expense is not booked for an entire month
- [ ] **Delete Accounting and Stock Ledger entries on deletion of transaction** (check)
- [ ] **Role Allowed to over bill ** (link): Users with this role are allowed to over bill above the allowance percentage
- [ ] **Prevent Sales Invoice when Customer is Overdue** (check): Enabling this option prevents the creation of a new Sales Invoice when the customer has an overdue limit set and their outstanding overdue amount exceeds that limit.
- [ ] **Role Allowed to Bypass Over Billing Restriction** (link): Users with this role can still submit invoices for customers who have crossed their Overdue Limit.

### Tax Settings

- [ ] **Enable Common Party Accounting** (check): Learn about <a href="https://docs.frappe.io/erpnext/user/manual/en/common_party_accounting" rel="noopener noreferrer">Common Party</a>

### Invoicing Features

- [ ] **Allow multi-currency invoices against single party account ** (check): Enabling this will allow creation of multi-currency invoices against single party account in company currency

### Others

- [ ] **Show balances in Chart of Accounts** (check)
- [ ] **Book tax loss on early payment discount** (check): Split Early Payment Discount Loss into Income and Tax Loss

### Journals

- [ ] **Merge similar Account Heads** (check): Merge rows with the same account head in the ledger for Journal Entries and Payment Entries only.

### Payment Reconciliation Settings

- [ ] **Auto reconcile Payments** (check)
- [ ] **Show taxes as table in print** (check)
- [ ] **Enable Automatic Party Matching** (check): Auto match and set the Party in Bank Transactions
- [ ] **Enable Fuzzy Matching** (check): Approximately match the description/party name against parties
- [ ] **Ignore Account closing balance** (check): Financial reports will be generated using GL Entry doctypes (should be enabled if Period Closing Voucher is not posted for all years sequentially or missing)
- [ ] **Round tax amount row-wise** (check): Tax Amount will be rounded on a row(items) level

### Reports

- [ ] **General Ledger remarks length** (int): Truncates 'Remarks' column to set character length
- [ ] **Accounts Receivable / Payable remarks length** (int): Truncates 'Remarks' column to set character length

### General Ledger Report

- [ ] **Enable Immutable Ledger** (check): On enabling this cancellation entries will be posted on the actual cancellation date and reports will consider cancelled entries as well
- [ ] **Calculate daily depreciation using total days in depreciation period** (check): Enable this option to calculate daily depreciation by considering the total number of days in the entire depreciation period, (including leap years) while using daily pro-rata based depreciation
- [ ] **Create payment requests in Draft status** (check): Payment Requests made from Sales / Purchase Invoice will be put in Draft explicitly
- [ ] **Auto Reconciliation job trigger** (int): Interval should be between 1 to 59 MInutes
- [ ] **Reconciliation queue size** (int): Documents Processed on each trigger. Queue Size should be between 5 and 100
- [ ] **Ignore Is Opening check for reporting** (check): Ignores legacy Is Opening field in GL Entry that allows adding opening balance post the system is in use while generating reports
- [ ] **Posting Date inheritance for exchange gain / loss** (select): Only applies for Normal Payments
- [ ] **Data fetch method** (select)

### Legacy Fields

- [ ] **Maintain same rate throughout internal Transaction** (check)
- [ ] **Action if same rate is not maintained throughout internal transaction** (select)
- [ ] **Role allowed to override stop action** (link)
- [ ] **Confirm before resetting posting date** (check): If enabled, user will be alerted before resetting posting date to current date in relevant transactions

### Item Price Settings

- [ ] **Allow Implicit Pegged Currency Conversion** (check): System will do an implicit conversion using the pegged currency. <br> Ex: Instead of AED -&gt; INR, system will do AED -&gt; USD -&gt; INR using the pegged exchange rate of AED against USD.
- [ ] **Automatically add taxes from Taxes and Charges Template** (check): If no taxes are set, and Taxes and Charges Template is selected, the system will automatically apply the taxes from the chosen template.
- [ ] **Fetch valuation rate for internal Transaction** (check)
- [ ] **Use legacy Budget Controller** (check): Enable this if you are experiencing issues with the new budget controller. Uses the older budget validation logic
- [ ] **Use legacy controller for Period Closing Voucher** (check)
- [ ] **PCV Job Timeout (seconds)** (int): Timeout (in seconds) for each background job enqueued by Process Period Closing Voucher
- [ ] **Role to Notify on Depreciation Failure** (link): Users with this role will be notified if the asset depreciation gets failed
- [ ] **Default Ageing Range** (data)

### Analytical Accounting

- [ ] **Enable Discounts and Margin** (check): Apply discounts and margins on products

### Payment Options

- [ ] **Enable Loyalty Point Program** (check)
- [ ] **Enable Accounting Dimensions** (check): Enable cost center, projects and other custom accounting dimensions
- [ ] **Enable Subscription** (check): Enable Subscription tracking in invoice
- [ ] **Fetch Payment Schedule in Payment Request** (check)
- [ ] **Match transfers within 'N' days** (int): Number of days to consider for matching transfers across bank accounts
- [ ] **Automatically run rules on unreconciled transactions** (check): If enabled, rule matching algorithm will run every hour

### Repost

- [ ] **Allowed DocTypes** (table)
- [ ] **Preview mode** (check): Runs a preview check on save before submission without making any actual changes.

### Stock Expense Accounting

- [ ] **Book Stock Expense GL Entries** (check): Books Purchase Expense and Expenses Added To Stock account pairs against stock value. On enabling this, the accounts become mandatory in Company or Item Defaults for Purchase Receipt, Purchase Invoice, Stock Entry, Stock Reconciliation and Landed Cost Voucher
- [ ] **Disable "Consider Accounting Dimension" Filter** (check)
