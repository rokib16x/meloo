import { buildCatalogue } from "@/platform/modules/catalogue";
import base from "./base/manifest";
import notes from "./notes/manifest";
import notes_tags from "./notes_tags/manifest";
import notes_digest from "./notes_digest/manifest";
import contacts from "./contacts/manifest";
import catalog from "./catalog/manifest";
import inventory from "./inventory/manifest";
import purchase from "./purchase/manifest";
import purchase_stock from "./purchase_stock/manifest";
import sales from "./sales/manifest";
import sales_stock from "./sales_stock/manifest";
import accounting from "./accounting/manifest";
import billing from "./billing/manifest";
import sales_billing from "./sales_billing/manifest";
import purchase_billing from "./purchase_billing/manifest";
import stock_account from "./stock_account/manifest";
import landed_cost from "./landed_cost/manifest";
import pack_coldchain from "./pack_coldchain/manifest";
import pos from "./pos/manifest";
import restaurant from "./restaurant/manifest";
import restaurant_stock from "./restaurant_stock/manifest";
import pos_stock from "./pos_stock/manifest";
import pos_accounting from "./pos_accounting/manifest";
import coldstorage from "./coldstorage/manifest";
import fleet from "./fleet/manifest";
import assets from "./assets/manifest";
import fleet_assets from "./fleet_assets/manifest";
import "./fleet_assets/hooks";
// Event handlers register themselves when imported.
import "./sales_billing/hooks";
import "./purchase_billing/hooks";
import "./stock_account/hooks";
import "./pos_stock/hooks";
import "./pos_accounting/hooks";
import "./restaurant_stock/hooks";

/** Every module shipped in this build. Add new modules here. */
export const catalogue = buildCatalogue([base, notes, notes_tags, notes_digest, contacts, catalog, inventory, purchase, purchase_stock, sales, sales_stock, accounting, billing, sales_billing, purchase_billing, stock_account, landed_cost, coldstorage, fleet, assets, fleet_assets, pack_coldchain, pos, pos_stock, pos_accounting, restaurant, restaurant_stock]);
