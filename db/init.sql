-- Runs automatically the FIRST time the Postgres container starts (empty database).

------------ All processed transactions ----------
CREATE TABLE IF NOT EXISTS transactions (
    id                UUID PRIMARY KEY,
    account_iban      TEXT          NOT NULL,
    counterparty_iban TEXT          NOT NULL,
    amount            NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    currency          CHAR(3)       NOT NULL,
    merchant          TEXT          NOT NULL,
    category          TEXT          NOT NULL,
    country           CHAR(2)       NOT NULL,
    ts                TIMESTAMPTZ   NOT NULL,              -- when the payment happened
    created_at        TIMESTAMPTZ   NOT NULL DEFAULT now() -- when we stored it
);

-- The detector asks "what did this account do in the last 24h?" for EVERY transaction.
-- This index makes that query fast.
CREATE INDEX IF NOT EXISTS idx_transactions_account_ts ON transactions (account_iban, ts DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_created_at ON transactions (created_at DESC);

-- ---------- Alerts raised by fraud rules ----------
CREATE TABLE IF NOT EXISTS alerts (
    id             BIGSERIAL PRIMARY KEY,
    transaction_id UUID        NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    rule           TEXT        NOT NULL,
    severity       TEXT        NOT NULL CHECK (severity IN ('low', 'medium', 'high')),
    reason         TEXT        NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_alerts_created_at ON alerts (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_transaction ON alerts (transaction_id);