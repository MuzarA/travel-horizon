-- Nomad Horizon — PostgreSQL schema.
-- The server runs this file on start; every statement is safe to run again.

-- Site settings: 'content' (texts, photos and contacts of the site), 'auth' (admin password hash), 'seeded' flag.
CREATE TABLE IF NOT EXISTS settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Admin sessions. Only a SHA-256 hash of the cookie token is stored.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash  text PRIMARY KEY,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions (expires_at);

-- Failed admin logins per IP address: 5 wrong passwords block the address for 15 minutes.
CREATE TABLE IF NOT EXISTS login_attempts (
  ip             text PRIMARY KEY,
  failures       int NOT NULL DEFAULT 0,
  blocked_until  timestamptz
);

-- Local hosts (P2P): applications from the site and approved hosts shown to travellers.
CREATE TABLE IF NOT EXISTS hosts (
  id             text PRIMARY KEY,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  example        boolean NOT NULL DEFAULT false,
  name           text NOT NULL,
  type           text NOT NULL,
  region         text NOT NULL,
  languages      jsonb NOT NULL DEFAULT '[]',
  about          text NOT NULL,
  about_lang     text NOT NULL DEFAULT 'en',
  offer          jsonb NOT NULL,
  contacts       jsonb NOT NULL DEFAULT '{}',
  show_contacts  boolean NOT NULL DEFAULT false,
  image          text NOT NULL DEFAULT '',
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hosts_status_idx ON hosts (status, created_at DESC);

-- Requests from travellers: a trip idea, a question about a place, a message to a host or a general enquiry.
CREATE TABLE IF NOT EXISTS requests (
  id                 text PRIMARY KEY,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz,
  first_response_at  timestamptz,
  status             text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'progress', 'done')),
  kind               text NOT NULL CHECK (kind IN ('trip', 'place', 'host', 'general')),
  name               text NOT NULL,
  contact            text NOT NULL,
  country            text NOT NULL DEFAULT '',
  month              text NOT NULL DEFAULT '',
  group_size         int CHECK (group_size BETWEEN 1 AND 99),
  note               text NOT NULL DEFAULT '',
  idea               text NOT NULL DEFAULT '',
  place              text NOT NULL DEFAULT '',
  host_id            text REFERENCES hosts (id) ON DELETE SET NULL,
  host_name          text NOT NULL DEFAULT '',
  lang               text NOT NULL DEFAULT 'en',
  page               text NOT NULL DEFAULT '',
  telegram           text NOT NULL DEFAULT 'off'
);
CREATE INDEX IF NOT EXISTS requests_created_idx ON requests (created_at DESC);
CREATE INDEX IF NOT EXISTS requests_status_idx ON requests (status);

-- Cookie-free visit statistics: one counter per day and event.
CREATE TABLE IF NOT EXISTS stats_daily (
  day    date NOT NULL,
  event  text NOT NULL,
  count  int NOT NULL DEFAULT 0,
  PRIMARY KEY (day, event)
);

-- Photos uploaded in the admin panel (JPEG, PNG, WebP), served at /uploads/<name>.
CREATE TABLE IF NOT EXISTS uploads (
  name        text PRIMARY KEY,
  mime        text NOT NULL,
  size        int NOT NULL,
  data        bytea NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Who did what in the admin panel.
CREATE TABLE IF NOT EXISTS audit_log (
  id      bigserial PRIMARY KEY,
  at      timestamptz NOT NULL DEFAULT now(),
  ip      text NOT NULL DEFAULT '',
  action  text NOT NULL,
  detail  text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS audit_log_at_idx ON audit_log (at DESC);

-- Visitor accounts (travellers who sign up on the site). Passwords: scrypt with a per-user salt.
CREATE TABLE IF NOT EXISTS users (
  id              bigserial PRIMARY KEY,
  email           text NOT NULL UNIQUE CHECK (email = lower(email) AND length(email) BETWEEN 3 AND 254),
  name            text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  password_salt   text NOT NULL,
  password_hash   text NOT NULL,
  email_verified  boolean NOT NULL DEFAULT false,
  lang            text NOT NULL DEFAULT 'en',
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_login_at   timestamptz
);

-- Visitor sessions. Only a SHA-256 hash of the cookie token is stored.
CREATE TABLE IF NOT EXISTS user_sessions (
  token_hash  text PRIMARY KEY,
  user_id     bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS user_sessions_user_idx ON user_sessions (user_id);
CREATE INDEX IF NOT EXISTS user_sessions_expires_idx ON user_sessions (expires_at);

-- One-time 6-digit codes sent by e-mail: 'verify' (confirm the address) and 'reset' (new password).
-- Only a hash of the code is stored; a code lives 15 minutes and allows 5 tries.
CREATE TABLE IF NOT EXISTS email_codes (
  user_id     bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  purpose     text NOT NULL CHECK (purpose IN ('verify', 'reset')),
  code_hash   text NOT NULL,
  attempts    int NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  PRIMARY KEY (user_id, purpose)
);

-- Requests sent by a signed-in visitor are linked to the account ("My requests").
ALTER TABLE requests ADD COLUMN IF NOT EXISTS user_id bigint REFERENCES users (id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS requests_user_idx ON requests (user_id, created_at DESC);

-- Sign-in by e-mail code (no password needed). One pending code per address; only its hash is stored.
-- Also used to confirm the address after a sign-up with a password: no session until the code is entered.
CREATE TABLE IF NOT EXISTS login_codes (
  email       text PRIMARY KEY CHECK (email = lower(email)),
  code_hash   text NOT NULL,
  attempts    int NOT NULL DEFAULT 0,
  name        text,
  lang        text NOT NULL DEFAULT 'en',
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL
);
-- Accounts created by a code have no password until the visitor sets one.
ALTER TABLE users ADD COLUMN IF NOT EXISTS has_password boolean NOT NULL DEFAULT true;
