-- Overtime pay. A contract with a multiplier pays hours worked above the company's daily hours at (basic / working hours in the month) x multiplier.
-- Empty means that contract does not pay overtime. The pay is part of the slip's earnings; these columns only show how much of it it is.
ALTER TABLE pay_contract ADD COLUMN overtime_multiplier numeric(4, 2) CHECK (overtime_multiplier IS NULL OR (overtime_multiplier > 0 AND overtime_multiplier <= 10));
ALTER TABLE pay_slip ADD COLUMN overtime_hours numeric(6, 2) NOT NULL DEFAULT 0 CHECK (overtime_hours >= 0);
ALTER TABLE pay_slip ADD COLUMN overtime_pay numeric(20, 2) NOT NULL DEFAULT 0 CHECK (overtime_pay >= 0 AND overtime_pay <= earnings);
