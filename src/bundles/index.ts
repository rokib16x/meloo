import type { Bundle } from "./types";
import { cafeDemo } from "./demo/cafe";
import { chainDemo } from "./demo/chain";
import { coldchainDemo } from "./demo/coldchain";
import { interiorDemo } from "./demo/interior";
import { pharmacyDemo } from "./demo/pharmacy";
import { restaurantDemo } from "./demo/restaurant";
import { supershopDemo } from "./demo/supershop";
import { tradingDemo } from "./demo/trading";
import { servicesDemo } from "./demo/services";

const FINANCE = ["Chief Accountant", "Billing Manager"];
const BACK_OFFICE = ["Inventory Manager", "Products Manager", "Contacts Manager", "Purchasing Manager", "Goods Receiver"];

export const BUNDLES: Bundle[] = [
  {
    id: "restaurant",
    label: "Restaurant",
    tagline: "Tables, kitchen tickets, recipes and a till.",
    description: "Dine-in and takeaway: a floor of tables with open tabs, choices like sauces and extras, kitchen and bar screens, and recipes that use up ingredients when a tab is paid. Purchasing, stock and books are included.",
    icon: "restaurant",
    modules: ["restaurant", "pos", "inventory", "purchase", "accounting", "billing"],
    roles: ["Restaurant Manager (stock)", "POS Manager (stock)", ...BACK_OFFICE, ...FINANCE],
    nextSteps: ["Add your tables and menu in Restaurant → Menu setup.", "Open a shift in Point of sale, then seat a table.", "Set recipes so ingredients come off stock when a tab is paid."],
    demo: restaurantDemo,
  },
  {
    id: "cafe",
    label: "Coffee shop",
    tagline: "A bar, a pastry case and a quick till.",
    description: "Drinks made to order with size, milk and extra-shot choices, recipes that track beans and milk, a pastry case, and a few tables. A lighter set than the restaurant: no purchasing or invoicing.",
    icon: "restaurant",
    modules: ["restaurant", "pos", "inventory", "accounting"],
    roles: ["Restaurant Manager (stock)", "POS Manager (stock)", "Inventory Manager", "Products Manager", "Contacts Manager", "Chief Accountant"],
    nextSteps: ["Edit the drinks menu and prices in Products.", "Open a shift in Point of sale and take your first order.", "Count your beans and milk in Inventory."],
    demo: cafeDemo,
  },
  {
    id: "supershop",
    label: "Supershop and retail",
    tagline: "Barcodes, price lists and fast checkout.",
    description: "A shop with scanned barcodes, carton barcodes that add a whole pack, price lists with quantity breaks, stock and purchasing, and one or more checkouts.",
    icon: "retail",
    modules: ["pos", "retail", "inventory", "purchase", "accounting", "billing"],
    roles: ["POS Manager (stock)", "Retail Manager", ...BACK_OFFICE, ...FINANCE],
    nextSteps: ["Import or add your products with their barcodes.", "Receive opening stock in Inventory.", "Open a checkout shift and scan something."],
    demo: supershopDemo,
  },
  {
    id: "pharmacy",
    label: "Pharmacy",
    tagline: "Batches, expiry and prescriptions.",
    description: "Medicines sold by batch with expiry warnings (expired stock is never sold), prescription and controlled medicines that only a pharmacist can dispense against a valid prescription, and a dispensing log.",
    icon: "pharmacy",
    modules: ["pharmacy", "pos", "inventory", "purchase", "accounting", "billing"],
    roles: ["Pharmacist (counter)", "POS Manager (stock)", ...BACK_OFFICE, ...FINANCE],
    nextSteps: ["Mark which medicines need a prescription in Pharmacy → Medicines.", "Receive stock with batch numbers and expiry dates.", "Give pharmacists the “Pharmacist (counter)” role."],
    demo: pharmacyDemo,
  },
  {
    id: "chain",
    label: "Chain and franchise",
    tagline: "Many outlets, one menu, fees from franchisees.",
    description: "Regions and outlets, franchise terms with royalty and marketing fees, a central menu per outlet, price changes pushed to groups of outlets, and a franchise report with royalty invoices.",
    icon: "chain",
    modules: ["chain", "restaurant", "pos", "inventory", "accounting", "billing"],
    roles: ["Chain Manager", "Restaurant Manager (stock)", "POS Manager (stock)", "Inventory Manager", "Products Manager", "Contacts Manager", ...FINANCE],
    nextSteps: ["Add your regions and outlets in Settings → Outlets.", "Set who runs each outlet and the fees in Chain → Outlets.", "Give each franchisee the “Franchisee” role, scoped to their outlets."],
    demo: chainDemo,
  },
  {
    id: "interior",
    label: "Interior company",
    tagline: "Quotations in phases, projects and installments.",
    description: "Quotations broken into phases with the cost you expect, projects that follow an accepted quotation, site costs against a budget, materials from stock, and installments invoiced as work is done.",
    icon: "interior",
    modules: ["interior", "accounting", "billing", "inventory", "purchase"],
    roles: ["Project Manager", "Inventory Manager", "Products Manager", "Contacts Manager", "Purchasing Manager", ...FINANCE],
    nextSteps: ["Open your first project in Interior projects.", "Write a quotation with phases and send it.", "When the client accepts, set the installments."],
    demo: interiorDemo,
  },
  {
    id: "coldchain",
    label: "Cold chain trading",
    tagline: "Import, cold storage, freezer vans and depreciation.",
    description: "Import and trading with letters of credit and landed cost, cold storage contracts billed by weight and rent, freezer vans with trips and crew pay, fixed assets with depreciation, and profit by business line and by van.",
    icon: "coldchain",
    modules: ["pack_coldchain", "sales", "purchase", "inventory"],
    roles: ["Cold Chain Manager", "Sales Manager", "Deliverer", ...BACK_OFFICE, ...FINANCE],
    nextSteps: ["Add your cold rooms and storage clients in Cold storage.", "Register your vans in Fleet.", "Open a letter of credit for your next import."],
    demo: coldchainDemo,
  },
  {
    id: "trading",
    label: "Trading and distribution",
    tagline: "Buy, store, sell, deliver and invoice.",
    description: "The everyday cycle for a wholesaler or distributor: purchase orders and receipts, stock, sales orders and deliveries, invoices and payments, with the books posting along the way.",
    icon: "sales",
    modules: ["sales", "crm", "purchase", "inventory", "accounting", "billing"],
    roles: ["Sales Manager", "CRM Manager", "Deliverer", ...BACK_OFFICE, ...FINANCE],
    nextSteps: ["Add your products and opening stock.", "Raise a purchase order and receive it.", "Quote a customer and deliver."],
    demo: tradingDemo,
  },
  {
    id: "services",
    label: "Agency and services",
    tagline: "Win clients, run projects, bill the hours.",
    description: "A pipeline of leads and deals, projects with tasks on a board, hours logged by the team on weekly timesheets, and invoices drafted from the billable hours, with the books posting along the way.",
    icon: "projects",
    modules: ["crm", "projects", "billing", "accounting"],
    roles: ["CRM Manager", "Projects Manager", "Contacts Manager", ...FINANCE],
    nextSteps: ["Add your clients in Contacts.", "Create a project, set its hourly rate and add tasks.", "Log hours on the timesheet, then invoice them from the project."],
    demo: servicesDemo,
  },
];

export const getBundle = (id: string): Bundle | undefined => BUNDLES.find((b) => b.id === id);
