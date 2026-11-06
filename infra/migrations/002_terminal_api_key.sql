-- Terminals authenticate to /sync/* with their own long-lived API key
-- (not a user JWT, which expires in 12h and isn't meant for an unattended
-- background worker). See apps/backend/src/sync/terminal-auth.guard.ts.
ALTER TABLE terminal ADD COLUMN api_key text UNIQUE;
