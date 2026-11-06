-- Branding lives on `store`, not in code, so commercializing this ERP to
-- another client later (see docs/ARCHITECTURE.md) is just a data change —
-- a new store row with its own logo/colors — never a code change.
ALTER TABLE store ADD COLUMN logo_url text;
ALTER TABLE store ADD COLUMN primary_color text NOT NULL DEFAULT '#3C1D00';
ALTER TABLE store ADD COLUMN accent_color text NOT NULL DEFAULT '#F3B500';
