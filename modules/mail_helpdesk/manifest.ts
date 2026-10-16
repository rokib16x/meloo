import { defineModule } from "@/platform/modules/define";

/** Glue: mail to a "ticket" address opens a helpdesk ticket, or adds a note to the ticket it answers. Installs itself when Inbound mail and Helpdesk are both present. */
export default defineModule({
  name: "mail_helpdesk",
  version: "0.1.0",
  label: "Inbound mail + Helpdesk",
  category: "Services",
  depends: ["mail_gateway", "helpdesk"],
  autoInstallWith: ["mail_gateway", "helpdesk"],
});
