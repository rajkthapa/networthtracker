-- User-set target price; NULL = no target. Row turns green once current_price >= target_price.
ALTER TABLE crypto_holdings ADD COLUMN IF NOT EXISTS target_price NUMERIC;
