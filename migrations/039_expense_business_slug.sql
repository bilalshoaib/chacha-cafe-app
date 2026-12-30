-- An expense is filed under one of the café's own counters, by brand slug.
--
-- business_type was VARCHAR(10), sized for 'cafe' and 'burger'. Another café's
-- counters are named by it, and their slugs run longer. Widened to match the
-- same column on invoices (migration 033). No rows change.
ALTER TABLE expenses ALTER COLUMN business_type TYPE VARCHAR(40);
