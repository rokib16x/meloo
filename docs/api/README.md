# API resource catalogue

One file per app. Each resource is a REST collection under `/api/v1/<name>` with the same shape (see [../12-api-spec.md](../12-api-spec.md)). The tables list the field set, states and actions to expose, and map each resource to its ERP model and ERPNext document type so existing connectors can be served by the compatibility layer.

Counts: **165 resources** in **18 apps**. API live today: products, contacts, stock levels (read), plus product create.

| App | Resource | ERP model | ERPNext | App built | Has actions |
|---|---|---|---|---|---|
| [Platform](platform.md) | `/api/v1/users` (User) | `res.users` | User | done | yes |
| [Platform](platform.md) | `/api/v1/companies` (Company) | `res.company` | Company | partial |  |
| [Platform](platform.md) | `/api/v1/outlets` (Outlet / branch) | `res.company` | Branch | done |  |
| [Platform](platform.md) | `/api/v1/currencies` (Currency) | `res.currency` | Currency | done | yes |
| [Platform](platform.md) | `/api/v1/currency-rates` (Currency rate) | `res.currency.rate` | Currency Exchange | done |  |
| [Platform](platform.md) | `/api/v1/languages` (Language) | `res.lang` | Language | partial |  |
| [Platform](platform.md) | `/api/v1/countries` (Country) | `res.country` | Country | missing |  |
| [Platform](platform.md) | `/api/v1/sequences` (Number sequence) | `ir.sequence` | Naming Series | done |  |
| [Platform](platform.md) | `/api/v1/attachments` (File attachment) | `ir.attachment` | File | done |  |
| [Platform](platform.md) | `/api/v1/notes` (Note on a record) | `mail.message` | Comment | done |  |
| [Platform](platform.md) | `/api/v1/activities` (Scheduled activity) | `mail.activity` | ToDo | done | yes |
| [Platform](platform.md) | `/api/v1/activity-types` (Activity type) | `mail.activity.type` | - | missing |  |
| [Platform](platform.md) | `/api/v1/activity-plans` (Activity plan) | `mail.activity.plan` | - | missing | yes |
| [Platform](platform.md) | `/api/v1/mail-templates` (Email template) | `mail.template` | Email Template | done | yes |
| [Platform](platform.md) | `/api/v1/automation-rules` (Automation rule) | `base.automation` | Auto Repeat | missing | yes |
| [Platform](platform.md) | `/api/v1/scheduled-actions` (Scheduled action) | `ir.cron` | Scheduled Job Type | partial | yes |
| [Platform](platform.md) | `/api/v1/saved-filters` (Saved filter (favourite)) | `ir.filters` | List View Settings | missing |  |
| [Platform](platform.md) | `/api/v1/exports` (Export template) | `ir.exports` | Data Export | missing |  |
| [Platform](platform.md) | `/api/v1/api-tokens` (API token) | `res.users` | API Key | done | yes |
| [Platform](platform.md) | `/api/v1/webhooks` (Webhook) | `base.automation` | Webhook | done | yes |
| [Platform](platform.md) | `/api/v1/custom-fields` (Custom field) | `ir.model` | Custom Field | done |  |
| [Platform](platform.md) | `/api/v1/roles` (Role) | `res.groups` | Role | done |  |
| [Platform](platform.md) | `/api/v1/companies-bank-accounts` (Company bank account) | `res.partner.bank` | Bank Account | partial |  |
| [Contacts](contacts.md) | `/api/v1/contacts` (Contact (customer, supplier, person)) | `res.partner` | Customer, Supplier, Contact, Address | done | yes |
| [Contacts](contacts.md) | `/api/v1/contact-tags` (Contact tag) | `res.partner.category` | Customer Group, Supplier Group | partial |  |
| [Contacts](contacts.md) | `/api/v1/industries` (Industry) | `res.partner.industry` | Industry Type | missing |  |
| [Contacts](contacts.md) | `/api/v1/banks` (Bank) | `res.bank` | Bank | missing |  |
| [Contacts](contacts.md) | `/api/v1/bank-accounts` (Contact bank account) | `res.partner.bank` | Bank Account | partial |  |
| [Products and prices](catalog.md) | `/api/v1/products` (Product) | `product.template` | Item | done | yes |
| [Products and prices](catalog.md) | `/api/v1/product-variants` (Product variant) | `product.product` | Item | done |  |
| [Products and prices](catalog.md) | `/api/v1/product-categories` (Product category) | `product.category` | Item Group | done |  |
| [Products and prices](catalog.md) | `/api/v1/product-attributes` (Product attribute) | `product.attribute` | Item Attribute | done |  |
| [Products and prices](catalog.md) | `/api/v1/product-tags` (Product tag) | `product.tag` | - | missing |  |
| [Products and prices](catalog.md) | `/api/v1/units` (Unit of measure) | `uom.uom` | UOM | done |  |
| [Products and prices](catalog.md) | `/api/v1/unit-categories` (Unit category) | `uom.category` | UOM Conversion Factor | partial |  |
| [Products and prices](catalog.md) | `/api/v1/pricelists` (Price list) | `product.pricelist` | Price List | done | yes |
| [Products and prices](catalog.md) | `/api/v1/vendor-prices` (Vendor price) | `product.supplierinfo` | Item Price, Item Supplier | done |  |
| [Products and prices](catalog.md) | `/api/v1/combos` (Combo / bundle) | `product.combo` | Product Bundle | partial |  |
| [Sales](sales.md) | `/api/v1/quotations` (Quotation / sales order) | `sale.order` | Quotation, Sales Order | done | yes |
| [Sales](sales.md) | `/api/v1/quotation-templates` (Quotation template) | `sale.order.template` | Quotation Template | done |  |
| [Sales](sales.md) | `/api/v1/sales-teams` (Sales team) | `crm.team` | Sales Person, Sales Team | missing | yes |
| [Sales](sales.md) | `/api/v1/order-close-reasons` (Close reason) | `sale.order.close.reason` | - | missing |  |
| [Sales](sales.md) | `/api/v1/delivery-methods` (Delivery method) | `delivery.carrier` | Shipping Rule | missing |  |
| [Sales](sales.md) | `/api/v1/subscription-plans` (Recurring plan) | `sale.subscription.plan` | Subscription Plan | missing |  |
| [Sales](sales.md) | `/api/v1/subscriptions` (Subscription) | `sale.order` | Subscription | missing | yes |
| [CRM](crm.md) | `/api/v1/leads` (Lead / opportunity) | `crm.lead` | Lead, Opportunity | missing | yes |
| [CRM](crm.md) | `/api/v1/crm-stages` (Pipeline stage) | `crm.stage` | Sales Stage | missing |  |
| [CRM](crm.md) | `/api/v1/lost-reasons` (Lost reason) | `crm.lost.reason` | Opportunity Lost Reason | missing |  |
| [CRM](crm.md) | `/api/v1/crm-tags` (Pipeline tag) | `crm.tag` | - | missing |  |
| [CRM](crm.md) | `/api/v1/campaigns` (Campaign) | `crm.lead` | Campaign | missing |  |
| [Purchasing](purchase.md) | `/api/v1/purchase-orders` (Request for quotation / purchase order) | `purchase.order` | Purchase Order, Request for Quotation, Supplier Quotation | done | yes |
| [Purchasing](purchase.md) | `/api/v1/purchase-agreements` (Purchase agreement) | `purchase.requisition` | Blanket Order | missing | yes |
| [Inventory](inventory.md) | `/api/v1/transfers` (Transfer (receipt, delivery, internal)) | `stock.picking` | Delivery Note, Purchase Receipt, Stock Entry | partial | yes |
| [Inventory](inventory.md) | `/api/v1/stock-moves` (Stock move) | `stock.move.line` | Stock Ledger Entry | done |  |
| [Inventory](inventory.md) | `/api/v1/operation-types` (Operation type) | `stock.picking.type` | Stock Entry Type | missing |  |
| [Inventory](inventory.md) | `/api/v1/warehouses` (Warehouse) | `stock.warehouse` | Warehouse | partial |  |
| [Inventory](inventory.md) | `/api/v1/locations` (Location) | `stock.location` | Warehouse | done |  |
| [Inventory](inventory.md) | `/api/v1/lots` (Lot / serial number) | `stock.lot` | Batch, Serial No | done |  |
| [Inventory](inventory.md) | `/api/v1/stock-levels` (Stock on hand) | `stock.quant` | Bin | done | yes |
| [Inventory](inventory.md) | `/api/v1/reorder-rules` (Reordering rule) | `stock.warehouse.orderpoint` | Item Reorder | done | yes |
| [Inventory](inventory.md) | `/api/v1/scrap-orders` (Scrap) | `stock.scrap` | Stock Entry | partial | yes |
| [Inventory](inventory.md) | `/api/v1/routes` (Route) | `stock.route` | - | missing |  |
| [Inventory](inventory.md) | `/api/v1/putaway-rules` (Putaway rule) | `stock.putaway.rule` | Putaway Rule | missing |  |
| [Inventory](inventory.md) | `/api/v1/package-types` (Package type) | `stock.package.type` | Shipment Parcel Template | missing |  |
| [Inventory](inventory.md) | `/api/v1/landed-costs` (Landed cost) | `stock.landed.cost` | Landed Cost Voucher | done | yes |
| [Inventory](inventory.md) | `/api/v1/stock-counts` (Stock count) | `stock.quant` | Stock Reconciliation | done | yes |
| [Accounting](accounting.md) | `/api/v1/accounts` (Account) | `account.account` | Account | done |  |
| [Accounting](accounting.md) | `/api/v1/account-groups` (Account group) | `account.group` | Account | missing |  |
| [Accounting](accounting.md) | `/api/v1/journals` (Journal) | `account.journal` | Mode of Payment, Account | partial |  |
| [Accounting](accounting.md) | `/api/v1/journal-entries` (Journal entry, invoice, bill or credit note) | `account.move` | Journal Entry, Sales Invoice, Purchase Invoice | done | yes |
| [Accounting](accounting.md) | `/api/v1/journal-items` (Journal item) | `account.move.line` | GL Entry | done | yes |
| [Accounting](accounting.md) | `/api/v1/payments` (Payment) | `account.payment` | Payment Entry | done | yes |
| [Accounting](accounting.md) | `/api/v1/batch-payments` (Batch payment) | `account.batch.payment` | Payment Order | done | yes |
| [Accounting](accounting.md) | `/api/v1/payment-methods` (Payment method) | `account.payment.method.line` | Mode of Payment | partial |  |
| [Accounting](accounting.md) | `/api/v1/bank-statement-lines` (Bank statement line) | `account.bank.statement.line` | Bank Transaction | done | yes |
| [Accounting](accounting.md) | `/api/v1/reconcile-models` (Reconciliation model) | `account.reconcile.model` | Bank Transaction Rule | missing | yes |
| [Accounting](accounting.md) | `/api/v1/taxes` (Tax) | `account.tax` | Sales Taxes and Charges Template, Purchase Taxes and Charges Template, Item Tax Template, Tax Withholding Category | done |  |
| [Accounting](accounting.md) | `/api/v1/fiscal-positions` (Fiscal position) | `account.fiscal.position` | Tax Rule | done |  |
| [Accounting](accounting.md) | `/api/v1/payment-terms` (Payment term) | `account.payment.term` | Payment Term, Payment Terms Template | partial |  |
| [Accounting](accounting.md) | `/api/v1/cash-rounding` (Cash rounding) | `account.cash.rounding` | - | missing |  |
| [Accounting](accounting.md) | `/api/v1/incoterms` (Incoterm) | `account.incoterms` | Incoterm | missing |  |
| [Accounting](accounting.md) | `/api/v1/analytic-plans` (Analytic plan) | `account.analytic.plan` | Accounting Dimension | done |  |
| [Accounting](accounting.md) | `/api/v1/analytic-accounts` (Analytic account) | `account.analytic.account` | Cost Center, Accounting Dimension | done |  |
| [Accounting](accounting.md) | `/api/v1/analytic-lines` (Analytic line) | `account.analytic.line` | Timesheet Detail | done |  |
| [Accounting](accounting.md) | `/api/v1/fiscal-years` (Fiscal year) | `account.fiscal.year` | Fiscal Year | done | yes |
| [Accounting](accounting.md) | `/api/v1/lock-dates` (Lock dates) | `account.change.lock.date` | Accounting Period | done |  |
| [Accounting](accounting.md) | `/api/v1/assets` (Asset) | `account.asset` | Asset | done | yes |
| [Accounting](accounting.md) | `/api/v1/depreciation-models` (Depreciation model) | `account.depreciation.model` | Asset Category | partial |  |
| [Accounting](accounting.md) | `/api/v1/loans` (Loan) | `account.loan` | - | missing | yes |
| [Accounting](accounting.md) | `/api/v1/followup-levels` (Follow-up level) | `account_followup.followup.line` | Dunning Type | partial |  |
| [Accounting](accounting.md) | `/api/v1/tax-returns` (Tax return) | `account.return` | Tax Withholding Entry | missing | yes |
| [Accounting](accounting.md) | `/api/v1/tax-return-types` (Tax return type) | `account.return.type` | - | missing |  |
| [Accounting](accounting.md) | `/api/v1/financial-reports` (Financial report definition) | `account.report` | Financial Report Template | missing |  |
| [Accounting](accounting.md) | `/api/v1/payment-providers` (Online payment provider) | `payment.provider` | Payment Gateway Account | missing | yes |
| [Manufacturing](manufacturing.md) | `/api/v1/boms` (Bill of materials) | `mrp.bom` | BOM | missing | yes |
| [Manufacturing](manufacturing.md) | `/api/v1/manufacturing-orders` (Manufacturing order) | `mrp.production` | Work Order | missing | yes |
| [Manufacturing](manufacturing.md) | `/api/v1/work-orders` (Work order) | `mrp.workorder` | Job Card | missing | yes |
| [Manufacturing](manufacturing.md) | `/api/v1/work-centers` (Work centre) | `mrp.workcenter` | Workstation | missing |  |
| [Manufacturing](manufacturing.md) | `/api/v1/operations` (Operation) | `mrp.routing.workcenter` | Operation, Routing | missing |  |
| [Manufacturing](manufacturing.md) | `/api/v1/unbuild-orders` (Unbuild order) | `mrp.unbuild` | Stock Entry | missing | yes |
| [Point of sale](pos.md) | `/api/v1/pos-configs` (Point of sale) | `pos.config` | POS Profile | done | yes |
| [Point of sale](pos.md) | `/api/v1/pos-sessions` (Session) | `pos.session` | POS Opening Entry, POS Closing Entry | done | yes |
| [Point of sale](pos.md) | `/api/v1/pos-orders` (POS order) | `pos.order` | POS Invoice | done | yes |
| [Point of sale](pos.md) | `/api/v1/pos-payments` (POS payment) | `pos.payment` | - | done |  |
| [Point of sale](pos.md) | `/api/v1/pos-payment-methods` (POS payment method) | `pos.payment.method` | Mode of Payment | done |  |
| [Point of sale](pos.md) | `/api/v1/pos-categories` (POS category) | `pos.category` | POS Item Group | partial |  |
| [Point of sale](pos.md) | `/api/v1/floors` (Floor plan) | `restaurant.floor` | - | done |  |
| [Point of sale](pos.md) | `/api/v1/presets` (Order preset) | `pos.preset` | - | missing |  |
| [Point of sale](pos.md) | `/api/v1/courses` (Course) | `pos.course` | - | missing |  |
| [Point of sale](pos.md) | `/api/v1/preparation-displays` (Preparation display) | `pos.prep.display` | - | partial |  |
| [Point of sale](pos.md) | `/api/v1/printers` (Printer) | `pos.printer` | - | partial |  |
| [Point of sale](pos.md) | `/api/v1/cash-denominations` (Coin or bill) | `pos.bill` | - | missing |  |
| [Projects, timesheets, planning](projects.md) | `/api/v1/projects` (Project) | `project.project` | Project | missing | yes |
| [Projects, timesheets, planning](projects.md) | `/api/v1/tasks` (Task) | `project.task` | Task | missing | yes |
| [Projects, timesheets, planning](projects.md) | `/api/v1/task-stages` (Task stage) | `project.task.type` | Task Type | missing |  |
| [Projects, timesheets, planning](projects.md) | `/api/v1/milestones` (Milestone) | `project.milestone` | - | missing | yes |
| [Projects, timesheets, planning](projects.md) | `/api/v1/project-updates` (Project update) | `project.update` | Project Update | missing |  |
| [Projects, timesheets, planning](projects.md) | `/api/v1/project-roles` (Project role) | `project.role` | - | missing |  |
| [Projects, timesheets, planning](projects.md) | `/api/v1/timesheets` (Timesheet line) | `account.analytic.line` | Timesheet | missing | yes |
| [Projects, timesheets, planning](projects.md) | `/api/v1/planning-slots` (Planning slot) | `planning.slot` | - | missing | yes |
| [Projects, timesheets, planning](projects.md) | `/api/v1/planning-roles` (Planning role) | `planning.role` | - | missing |  |
| [Projects, timesheets, planning](projects.md) | `/api/v1/shift-templates` (Shift template) | `planning.slot.template` | Shift Type | missing |  |
| [Helpdesk](helpdesk.md) | `/api/v1/tickets` (Ticket) | `helpdesk.ticket` | Issue | missing | yes |
| [Helpdesk](helpdesk.md) | `/api/v1/helpdesk-teams` (Helpdesk team) | `helpdesk.team` | - | missing |  |
| [Helpdesk](helpdesk.md) | `/api/v1/ticket-stages` (Ticket stage) | `helpdesk.stage` | - | missing |  |
| [Helpdesk](helpdesk.md) | `/api/v1/sla-policies` (SLA policy) | `helpdesk.sla` | Service Level Agreement | missing |  |
| [People](hr.md) | `/api/v1/employees` (Employee) | `hr.employee` | Employee | missing | yes |
| [People](hr.md) | `/api/v1/departments` (Department) | `hr.department` | Department | missing |  |
| [People](hr.md) | `/api/v1/job-positions` (Job position) | `hr.job` | Designation, Job Opening | missing | yes |
| [People](hr.md) | `/api/v1/employee-types` (Employee type) | `hr.employee.type` | Employment Type | missing |  |
| [People](hr.md) | `/api/v1/work-locations` (Work location) | `hr.work.location` | - | missing |  |
| [People](hr.md) | `/api/v1/working-schedules` (Working schedule) | `resource.calendar` | Holiday List, Shift Type | missing |  |
| [People](hr.md) | `/api/v1/skills` (Skill) | `hr.skill` | Skill | missing |  |
| [People](hr.md) | `/api/v1/leave-requests` (Time off request) | `hr.leave` | Leave Application | missing | yes |
| [People](hr.md) | `/api/v1/leave-allocations` (Time off allocation) | `hr.leave.allocation` | Leave Allocation | missing | yes |
| [People](hr.md) | `/api/v1/leave-types` (Time off type) | `hr.leave.type` | Leave Type | missing |  |
| [People](hr.md) | `/api/v1/accrual-plans` (Accrual plan) | `hr.leave.accrual.plan` | Leave Policy | missing |  |
| [People](hr.md) | `/api/v1/company-holidays` (Company holiday) | `resource.calendar.leaves` | Holiday List | missing |  |
| [People](hr.md) | `/api/v1/attendance` (Attendance) | `hr.attendance` | Attendance | missing | yes |
| [People](hr.md) | `/api/v1/expenses` (Expense) | `hr.expense` | Expense Claim | missing | yes |
| [People](hr.md) | `/api/v1/payslips` (Payslip) | `hr.payslip` | Salary Slip | missing | yes |
| [People](hr.md) | `/api/v1/pay-runs` (Pay run) | `hr.payslip.run` | Payroll Entry | missing | yes |
| [People](hr.md) | `/api/v1/salary-structures` (Salary structure) | `hr.payroll.structure` | Salary Structure | missing |  |
| [People](hr.md) | `/api/v1/salary-rules` (Salary rule) | `hr.salary.rule` | Salary Component | missing |  |
| [People](hr.md) | `/api/v1/salary-rule-parameters` (Rule parameter) | `hr.rule.parameter` | - | missing |  |
| [People](hr.md) | `/api/v1/applicants` (Applicant) | `hr.applicant` | Job Applicant | missing | yes |
| [People](hr.md) | `/api/v1/recruitment-stages` (Recruitment stage) | `hr.recruitment.stage` | Job Applicant | missing |  |
| [Email marketing](marketing.md) | `/api/v1/mailings` (Mailing) | `mailing.mailing` | Email Campaign, Newsletter | missing | yes |
| [Email marketing](marketing.md) | `/api/v1/mailing-lists` (Mailing list) | `mailing.list` | Email Group | missing |  |
| [Email marketing](marketing.md) | `/api/v1/mailing-contacts` (Mailing contact) | `mailing.contact` | Email Group Member | missing | yes |
| [Email marketing](marketing.md) | `/api/v1/blocked-emails` (Blocked email) | `mail.blacklist` | Email Domain Blocklist | missing |  |
| [Events](events.md) | `/api/v1/events` (Event) | `event.event` | Event | missing | yes |
| [Events](events.md) | `/api/v1/event-tickets` (Event ticket) | `event.ticket` | - | missing |  |
| [Events](events.md) | `/api/v1/event-registrations` (Registration) | `event.registration` | - | missing | yes |
| [Calendar and appointments](calendar.md) | `/api/v1/calendar-events` (Meeting) | `calendar.event` | Event | missing | yes |
| [Calendar and appointments](calendar.md) | `/api/v1/appointment-types` (Appointment type) | `appointment.type` | Appointment Booking Settings | missing | yes |
| [Calendar and appointments](calendar.md) | `/api/v1/appointment-resources` (Bookable resource) | `appointment.resource` | - | missing |  |
| [Documents, knowledge, signatures](documents.md) | `/api/v1/documents` (Document) | `documents.document` | File | partial | yes |
| [Documents, knowledge, signatures](documents.md) | `/api/v1/knowledge-articles` (Knowledge article) | `knowledge.article` | Wiki Page | missing | yes |
| [Documents, knowledge, signatures](documents.md) | `/api/v1/sign-templates` (Signature template) | `sign.template` | - | missing | yes |
| [Documents, knowledge, signatures](documents.md) | `/api/v1/sign-requests` (Signature request) | `sign.request` | - | missing | yes |
| [Documents, knowledge, signatures](documents.md) | `/api/v1/dashboards` (Dashboard) | `spreadsheet.dashboard` | Dashboard | missing | yes |
| [Website and shop](website.md) | `/api/v1/public-categories` (Shop category) | `product.public.category` | Website Item Group | missing |  |
| [Website and shop](website.md) | `/api/v1/website-pages` (Website page) | `website.page` | Web Page | missing | yes |
| [Website and shop](website.md) | `/api/v1/blog-posts` (Blog post) | `blog.post` | Blog Post | missing | yes |
