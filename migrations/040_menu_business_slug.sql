-- Menu items and deals sit on one of the café's own counters, by brand slug.
--
-- As migration 039 did for expenses: these columns were sized for 'cafe' and
-- 'burger', and another café's slugs run longer. No rows change.
ALTER TABLE menu_items ALTER COLUMN business_type TYPE VARCHAR(40);
ALTER TABLE deals      ALTER COLUMN business_type TYPE VARCHAR(40);
ALTER TABLE orders     ALTER COLUMN business_type TYPE VARCHAR(40);
