-- Household members: an account can belong to a person (e.g. "Rj", "Wife").
-- NULL owner = shared / joint. Safe to re-run.

ALTER TABLE accounts ADD COLUMN IF NOT EXISTS owner TEXT;

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS household_members TEXT[] NOT NULL DEFAULT '{}';
