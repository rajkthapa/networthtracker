-- Blue check: avg_buy_price was traced to on-chain purchases. The note says how.
ALTER TABLE crypto_holdings
  ADD COLUMN IF NOT EXISTS cost_basis_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS cost_basis_note TEXT;
