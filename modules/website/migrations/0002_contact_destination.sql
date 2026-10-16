-- Where a contact form message goes besides the Messages list: nowhere else, a CRM lead, a helpdesk ticket, or both (when those apps are on).
ALTER TABLE web_setting ADD COLUMN contact_destination text NOT NULL DEFAULT 'lead' CHECK (contact_destination IN ('messages', 'lead', 'ticket', 'both'));
