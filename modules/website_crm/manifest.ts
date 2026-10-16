import { defineModule } from "@/platform/modules/define";

/** Glue: a message from the website's contact form becomes a lead in the CRM. Installs itself when Website and CRM are both present. */
export default defineModule({
  name: "website_crm",
  version: "0.1.0",
  label: "Website + CRM",
  category: "Sales",
  depends: ["website", "crm"],
  autoInstallWith: ["website", "crm"],
});
