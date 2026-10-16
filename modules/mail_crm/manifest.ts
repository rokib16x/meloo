import { defineModule } from "@/platform/modules/define";

/** Glue: mail to a "lead" address becomes a CRM lead. Installs itself when Inbound mail and CRM are both present. */
export default defineModule({
  name: "mail_crm",
  version: "0.1.0",
  label: "Inbound mail + CRM",
  category: "Sales",
  depends: ["mail_gateway", "crm"],
  autoInstallWith: ["mail_gateway", "crm"],
});
