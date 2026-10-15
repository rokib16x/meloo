import { buildCatalogue } from "@/platform/modules/catalogue";
import base from "./base/manifest";
import notes from "./notes/manifest";
import notes_tags from "./notes_tags/manifest";
import notes_digest from "./notes_digest/manifest";
import contacts from "./contacts/manifest";
import catalog from "./catalog/manifest";
import inventory from "./inventory/manifest";

/** Every module shipped in this build. Add new modules here. */
export const catalogue = buildCatalogue([base, notes, notes_tags, notes_digest, contacts, catalog, inventory]);
