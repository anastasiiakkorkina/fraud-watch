# FraudWatch

Real-time fraud detection for bank transactions — a learning project on Docker, event streaming and CI/CD.

![FraudWatch live dashboard](docs/images/dashboard.png)

## Overview

FraudWatch simulates a stream of bank transactions and checks each one against a set of fraud rules.
Suspicious payments raise alerts with a severity and a human-readable reason.

The detection logic is implemented as **pure functions**: they take a transaction and the account's recent history and return alerts, without accessing a database or network. This keeps the core logic simple to reason about and fast to test.

## Fraud rules

| Rule            | Fires when                                                          | Severity | Real-world pattern |
|-----------------|---------------------------------------------------------------------|----------|--------------------|
| `LARGE_AMOUNT`  | a single payment of 10,000 EUR or more                              | high     | large transfers require review |
| `HIGH_VELOCITY` | more than 5 payments from one account within 60 seconds             | medium   | stolen card being drained quickly |
| `NEW_COUNTRY`   | a payment from a country never used by this account (requires ≥ 3 earlier payments) | medium | cloned card used abroad |
| `STRUCTURING`   | 3 or more payments between 9,000 and 9,999 EUR                      | high     | splitting money to stay below the reporting limit |

All thresholds are defined in one place (`defaultRuleConfig` in [`src/detector/rules.ts`](src/detector/rules.ts)).

## Design decisions

- **Redis Streams with a consumer group instead of Pub/Sub.** A message is acknowledged (`XACK`) only after it has been stored. If the detector or the database fails, unacknowledged messages stay in Redis and are processed after a restart — no transaction is lost. This was verified in practice: during a database connection error, all pending transactions were processed once the connection was fixed.
- **Idempotent writes.** `ON CONFLICT (id) DO NOTHING` makes re-processing the same message harmless (*at-least-once delivery + idempotency*).
- **Atomic storage.** A transaction and its alerts are saved in one database transaction (`BEGIN` / `COMMIT` / `ROLLBACK`).
- **Parameterized SQL queries** (`$1, $2, ...`) — values are never concatenated into SQL, which prevents SQL injection.
- **Exact money type.** Amounts are stored as `NUMERIC(12,2)`, not floating point.
- **Masked account numbers in logs** (`AT07 **** **** 3369`) — full IBANs are personal data and do not belong in logs.
- **Configuration via environment variables** with local defaults, so the same code runs on a laptop and in containers.
- **Masked account numbers in the API** — responses never contain a full IBAN, only the masked form.
- **Generic error responses** — the API logs error details on the server and returns only `internal error` to the client.
- **Graceful shutdown** on `SIGINT` / `SIGTERM`: connections are closed cleanly.

## Synthetic data

No real customer data is used. The generator creates:

- customer accounts with **valid Austrian IBANs** (ISO 13616 check digits),
- mostly ordinary payments (groceries, transport, restaurants, ...) with realistic amounts,
- occasionally a **suspicious pattern** — a large transfer, a burst of payments, a payment from a distant country, or structured deposits — so the detector can be verified end to end.

## Architecture

```
generator ──XADD──▶ Redis Stream ──XREADGROUP──▶ detector ──▶ PostgreSQL ◀── api ◀── dashboard (browser)
                    (transactions)               (rules, XACK)  (transactions, alerts)   (Express)
```

| Service     | Role |
|-------------|------|
| `generator` | creates synthetic transactions and publishes them to the Redis Stream |
| `detector`  | reads the stream in a consumer group, applies the fraud rules, stores transactions and alerts, acknowledges the message |
| `api`       | read-only HTTP API over PostgreSQL and a live dashboard |

### API endpoints

| Endpoint                         | Returns |
|----------------------------------|---------|
| `GET /health`                    | `{"status":"ok"}`, or `503` if the database is unreachable |
| `GET /api/stats`                 | totals, share of flagged transactions, transactions in the last minute, alerts per rule |
| `GET /api/alerts?limit=50`       | latest alerts with their transaction |
| `GET /api/transactions?limit=50` | latest transactions with a `flagged` flag |

`limit` accepts whole numbers from 1 to 200 (default 50).

## Project structure

```
src/
├── shared/
│   ├── config.ts      # settings from environment variables (with local defaults)
│   ├── db.ts          # PostgreSQL pool, account history query, atomic save of transaction + alerts
│   └── iban.ts        # IBAN validation, generation and masking
├── detector/
│   ├── index.ts       # detector service: reads the Redis Stream (consumer group), evaluates, stores, XACK
│   ├── rules.ts       # fraud rules (pure functions)
│   └── types.ts       # Transaction and Alert data types
├── generator/
│   ├── index.ts       # generator service: publishes synthetic transactions to the Redis Stream
│   └── fake.ts        # synthetic transaction generator
└── api/
    ├── index.ts       # API service (Express): /health, /api/stats, /api/alerts, /api/transactions
    └── public/
        └── index.html # live dashboard, refreshes every 3 seconds
tests/
├── iban.test.ts
├── rules.test.ts
└── generator.test.ts  # generator + rules together: every injected pattern must be detected
db/
└── init.sql           # PostgreSQL schema (transactions, alerts, indexes), runs on first start
docs/
└── images/            # screenshots of the running services
docker-compose.yml     # PostgreSQL and Redis for local development
```

## Development

Requirements: Node.js 22+

```bash
npm install          # install dependencies
npm test             # run unit tests
npm run typecheck    # check TypeScript types

docker compose up -d        # start PostgreSQL and Redis
docker compose ps           # wait until both are (healthy)
```

Then start the services in three terminals:

```bash
npm run dev:detector        # terminal 1
npm run dev:generator       # terminal 2
npm run dev:api             # terminal 3 — dashboard at http://localhost:3000
```

The generator publishes transactions and occasionally injects a suspicious pattern:

![Generator output](docs/images/generator_output.png)

The detector reads them from the stream and raises alerts for the same accounts (e.g. the `large` pattern for `AT80 **** **** 7862` becomes a `LARGE_AMOUNT` alert, the `burst` for `AT34 **** **** 1191` becomes `HIGH_VELOCITY`):

![Detector output](docs/images/detector_output.png)

Inspect the results in the database:

```bash
docker compose exec postgres psql -U fraud -d fraud
```

```sql
SELECT a.rule, a.severity, t.account_iban, t.amount, t.country
FROM alerts a JOIN transactions t ON t.id = a.transaction_id
ORDER BY a.created_at DESC LIMIT 10;
```

Tests use a **seeded random generator**, so results are identical on every run.

Stop everything with `Ctrl + C` and `docker compose down` (add `-v` to delete the data).

## Tech stack

TypeScript · Node.js · Express · Vitest · Redis Streams · PostgreSQL · Docker · GitHub Actions

## License

[MIT](LICENSE)