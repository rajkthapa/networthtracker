-- DECIMAL(15,2) rounded sub-cent coins (GALA, ROSE, BRETT, PEPE...) to 0.00 on save.
-- Unconstrained NUMERIC keeps the exact price.
ALTER TABLE crypto_holdings
  ALTER COLUMN current_price TYPE NUMERIC,
  ALTER COLUMN avg_buy_price TYPE NUMERIC;
ALTER TABLE price_history ALTER COLUMN price TYPE NUMERIC;
