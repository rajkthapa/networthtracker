-- Monthly average per expense category for a whole year, typed in by the user.
-- For years with no transactions in the app (e.g. copied from a budget sheet),
-- so /annual can show and compare them. Safe to re-run.
CREATE TABLE IF NOT EXISTS annual_budgets (
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  year INTEGER NOT NULL CHECK (year BETWEEN 1950 AND 2200),
  category TEXT NOT NULL, -- default_categories.id or user_categories.id
  monthly DECIMAL(15,2) NOT NULL CHECK (monthly >= 0),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (user_id, year, category)
);
ALTER TABLE annual_budgets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can CRUD own annual_budgets" ON annual_budgets;
CREATE POLICY "Users can CRUD own annual_budgets" ON annual_budgets FOR ALL USING (auth.uid() = user_id);
