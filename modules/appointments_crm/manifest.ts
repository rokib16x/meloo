import { defineModule } from "@/platform/modules/define";

/** Glue: a booking of a kind set to "create a lead" becomes a lead in the CRM. Installs itself when Appointments and CRM are both present. */
export default defineModule({
  name: "appointments_crm",
  version: "0.1.0",
  label: "Appointments + CRM",
  category: "Sales",
  depends: ["appointments", "crm"],
  autoInstallWith: ["appointments", "crm"],
});
