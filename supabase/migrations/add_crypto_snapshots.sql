-- Monthly crypto portfolio value. Crypto lives in crypto_holdings (not accounts),
-- so it has no account_snapshots row; this gives it month-over-month history.
-- Current month is auto-recorded by the app; past months can be typed on /history.
-- Safe to re-run.

CREATE TABLE IF NOT EXISTS crypto_snapshots (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  month TEXT NOT NULL, -- yyyy-mm
  value DECIMAL(15,2) NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, month)
);
ALTER TABLE crypto_snapshots ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can CRUD own crypto_snapshots" ON crypto_snapshots;
CREATE POLICY "Users can CRUD own crypto_snapshots" ON crypto_snapshots FOR ALL USING (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_crypto_snapshots_user_month ON crypto_snapshots(user_id, month);
