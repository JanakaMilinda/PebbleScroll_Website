ALTER TABLE orders ADD COLUMN transfer_hash TEXT;
ALTER TABLE orders ADD COLUMN transfer_until INTEGER;
ALTER TABLE orders ADD COLUMN destination TEXT;
ALTER TABLE orders ADD COLUMN transfer_year INTEGER;
ALTER TABLE orders ADD COLUMN transfers INTEGER DEFAULT 0;
