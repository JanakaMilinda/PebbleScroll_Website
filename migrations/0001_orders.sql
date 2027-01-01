CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  installation TEXT NOT NULL,
  plan TEXT NOT NULL,
  amount TEXT NOT NULL,
  receipt TEXT NOT NULL,
  created INTEGER NOT NULL,
  capturing INTEGER DEFAULT 0,
  capture TEXT UNIQUE,
  email TEXT,
  issued INTEGER,
  expires INTEGER,
  license TEXT,
  sent INTEGER DEFAULT 0,
  requested INTEGER DEFAULT 0
);
CREATE INDEX renewals ON orders(mode, installation, expires);
CREATE INDEX fulfillment ON orders(mode, capturing, sent);
