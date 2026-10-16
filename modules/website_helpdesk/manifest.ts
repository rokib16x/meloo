import { defineModule } from "@/platform/modules/define";

/** Glue: a contact form message can become a helpdesk ticket (when the website's contact setting says so). Installs itself when Website and Helpdesk are both present. */
export default defineModule({
  name: "website_helpdesk",
  version: "0.1.0",
  label: "Website + Helpdesk",
  category: "Services",
  depends: ["website", "helpdesk"],
  autoInstallWith: ["website", "helpdesk"],
});
