-- Borrowed amount per coin. Net position = quantity - loan_quantity (quantity can be 0 for loan-only coins).
ALTER TABLE crypto_holdings
  ADD COLUMN IF NOT EXISTS loan_quantity NUMERIC NOT NULL DEFAULT 0 CHECK (loan_quantity >= 0);
