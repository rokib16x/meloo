-- Rate limiting counters. Not tenant data: keys are opaque (hashes of address, company and email), so one table serves everyone.
CREATE TABLE rate_limit (
  key text PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT now(),
  hits int NOT NULL DEFAULT 0
);
CREATE INDEX rate_limit_window_idx ON rate_limit (window_start);
