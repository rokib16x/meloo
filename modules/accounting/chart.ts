/** The starter chart of accounts every company gets. Codes are free to extend; settings point at the ones the system needs. */
export type AccountType = "asset" | "liability" | "equity" | "income" | "expense";
export type AccountSubtype = "receivable" | "payable" | "bank" | "cash" | "tax" | "stock" | "fixed" | "other";

export const STARTER_ACCOUNTS: { code: string; name: string; type: AccountType; subtype?: AccountSubtype }[] = [
  { code: "1000", name: "Cash in hand", type: "asset", subtype: "cash" },
  { code: "1010", name: "Bank accounts", type: "asset", subtype: "bank" },
  { code: "1100", name: "Accounts receivable", type: "asset", subtype: "receivable" },
  { code: "1150", name: "Advances to suppliers", type: "asset" },
  { code: "1200", name: "Inventory", type: "asset", subtype: "stock" },
  { code: "1300", name: "VAT receivable (input VAT)", type: "asset", subtype: "tax" },
  { code: "1400", name: "Prepaid expenses", type: "asset" },
  { code: "1500", name: "Vehicles", type: "asset", subtype: "fixed" },
  { code: "1510", name: "Buildings and equipment", type: "asset", subtype: "fixed" },
  { code: "1590", name: "Accumulated depreciation", type: "asset", subtype: "fixed" },
  { code: "2000", name: "Accounts payable", type: "liability", subtype: "payable" },
  { code: "2050", name: "Goods received not billed", type: "liability" },
  { code: "2100", name: "VAT payable (output VAT)", type: "liability", subtype: "tax" },
  { code: "2200", name: "Customer advances", type: "liability" },
  { code: "2300", name: "Staff and crew payable", type: "liability" },
  { code: "2400", name: "Loans and LC liabilities", type: "liability" },
  { code: "3000", name: "Owner's capital", type: "equity" },
  { code: "3100", name: "Retained earnings", type: "equity" },
  { code: "4000", name: "Sales of goods", type: "income" },
  { code: "4100", name: "Cold storage income", type: "income" },
  { code: "4200", name: "Transport income", type: "income" },
  { code: "4900", name: "Other income", type: "income" },
  { code: "5000", name: "Cost of goods sold", type: "expense" },
  { code: "5100", name: "Duty and import charges", type: "expense" },
  { code: "5200", name: "Fuel", type: "expense" },
  { code: "5210", name: "Toll and road charges", type: "expense" },
  { code: "5300", name: "Crew pay", type: "expense" },
  { code: "5400", name: "Salaries", type: "expense" },
  { code: "5500", name: "Rent and utilities", type: "expense" },
  { code: "5600", name: "Depreciation", type: "expense" },
  { code: "5700", name: "Bank charges", type: "expense" },
  { code: "5900", name: "Other expenses", type: "expense" },
  { code: "5950", name: "Stock adjustments and wastage", type: "expense" },
];

export const STARTER_JOURNALS: { code: string; name: string; kind: "sales" | "purchase" | "bank" | "cash" | "general" }[] = [
  { code: "SAL", name: "Sales", kind: "sales" },
  { code: "PUR", name: "Purchases", kind: "purchase" },
  { code: "BNK", name: "Bank", kind: "bank" },
  { code: "CSH", name: "Cash", kind: "cash" },
  { code: "GEN", name: "General", kind: "general" },
];

/** What the system posts to, by purpose. Each points at an account code above; change it in Settings. */
export const DEFAULT_SETTINGS: Record<string, string> = {
  receivable: "1100",
  payable: "2000",
  stock: "1200",
  cogs: "5000",
  goods_received_not_billed: "2050",
  vat_output: "2100",
  vat_input: "1300",
  sales_income: "4000",
  stock_adjustment: "5950",
  bank: "1010",
  cash: "1000",
  customer_advance: "2200",
  retained_earnings: "3100",
  purchase_expense: "5900",
};
