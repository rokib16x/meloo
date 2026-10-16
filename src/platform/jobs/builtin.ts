import { withAdmin, withTenant } from "../db/tx";
import { purgeRemovedFiles } from "../files/service";
import { deliverPending, envTransport } from "../mail/outbox";
import { defineJob } from "./index";

// Send the mail that is waiting (password resets and the like). Without a mail server it does nothing and loses nothing.
defineJob({
  type: "mail.deliver",
  everySeconds: 60,
  handler: async ({ tenantId }) => {
    const transport = await envTransport();
    if (!transport) return;
    const r = await deliverPending(tenantId, transport);
    if (r.failed > 0) throw new Error(`${r.failed} message(s) could not be sent; they will be tried again.`);
  },
});

// Tidy up what piles up: expired sessions and reset links, old sent mail, finished jobs, old rate-limit counters.
defineJob({
  type: "maintenance.purge",
  everySeconds: 60 * 60,
  handler: async ({ tenantId }) => {
    await withTenant(tenantId, async (tx) => {
      await tx.query("DELETE FROM session WHERE expires_at < now()");
      await tx.query("DELETE FROM password_reset WHERE expires_at < now() - interval '1 day' OR used_at < now() - interval '1 day'");
      await tx.query("DELETE FROM outbox WHERE status = 'sent' AND sent_at < now() - interval '30 days'");
      await tx.query("DELETE FROM job WHERE status = 'done' AND finished_at < now() - interval '14 days'");
      await tx.query("DELETE FROM api_event WHERE at < now() - interval '30 days'");
      await tx.query("DELETE FROM api_token WHERE expires_at IS NOT NULL AND expires_at < now() - interval '1 day'");
    });
    await purgeRemovedFiles(tenantId);
    await withAdmin((tx) => tx.query("DELETE FROM rate_limit WHERE window_start < now() - interval '2 days'"));
  },
});
