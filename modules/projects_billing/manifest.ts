import { defineModule } from "@/platform/modules/define";

/** Glue: invoice the billable hours of a project. Installs itself when Projects and Invoicing are both present. */
export default defineModule({
  name: "projects_billing",
  version: "0.1.0",
  label: "Projects + Invoicing",
  category: "Finance",
  depends: ["projects", "billing"],
  autoInstallWith: ["projects", "billing"],
  groups: [{ key: "projects_billing.invoicer", label: "Invoicer (bill project hours)", implies: ["billing.user", "projects.manager"], scopable: false }],
  roles: [{ name: "Project Invoicer", groups: ["projects_billing.invoicer"] }],
});
