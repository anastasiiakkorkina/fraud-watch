# FraudWatch

Real-time fraud detection for bank transactions — a learning project on Docker, event streaming and CI/CD.

![FraudWatch live dashboard](docs/images/dashboard.png)
[![CI](https://github.com/anastasiiakkorkina/fraud-watch/actions/workflows/ci.yml/badge.svg)](https://github.com/anastasiiakkorkina/fraud-watch/actions/workflows/ci.yml)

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
Dockerfile             # multi-stage build: deps → TypeScript build → small runtime image (non-root)
.dockerignore          
docker-compose.yml     # whole system: postgres, redis, detector, generator, api
.env.example         
tsconfig.json          
tsconfig.build.json    
```

## Run with Docker

Requirements: Docker with Docker Compose.

The whole system — PostgreSQL, Redis, detector, generator and API — runs from a single `docker-compose.yml`. All three app services use the same image (`fraud-watch:local`), built from the `Dockerfile`.

### 1. Configure

```bash
cp .env.example .env   # then set your own POSTGRES_PASSWORD
```

| Variable            | Default  | Meaning |
|---------------------|----------|---------|
| `POSTGRES_PASSWORD` | `fraud`  | password of the `fraud` database user |
| `TX_PER_SECOND`     | `2`      | how many transactions the generator publishes per second |
| `SUSPICIOUS_RATE`   | `0.08`   | share of suspicious patterns (0–1) |

### 2. Start

```bash
docker compose up --build -d   # build the image and start all services in the background
docker compose ps              # wait until postgres, redis and api are (healthy)
```

Dashboard: <http://localhost:3000>

### Everyday commands

```bash
docker compose logs -f detector     # follow the logs of one service (detector, generator, api, ...)
docker compose logs -f              # follow the logs of all services
docker compose restart generator    # restart one service
docker compose stop                 # stop containers, keep them and the data
docker compose start                # start stopped containers again
docker compose up --build -d        # rebuild and restart after a code change
docker compose exec postgres psql -U fraud -d fraud   # open a SQL shell
```

### Stop and clean up

```bash
docker compose down        # stop and remove containers — the database data is kept
docker compose down -v     # also delete the volume (pgdata) — all transactions and alerts are lost
docker compose down -v --rmi local   # additionally remove the built fraud-watch:local image
```

### Changing the database password

PostgreSQL reads `POSTGRES_PASSWORD` and runs `db/init.sql` **only on the first start**, when the `pgdata` volume is empty. If you change the password in `.env` later, the existing database still has the old one and the services fail with `password authentication failed`.

To apply the new password, recreate the database (this **deletes all stored data**):

```bash
docker compose down -v           # remove containers and the old database volume
docker compose up --build -d     # create a fresh database with the new password
```

The same applies to changes in `db/init.sql`.

## Local development

Requirements: Node.js 22+

```bash
npm install          # install dependencies
npm test             # run unit tests
npm run typecheck    # check TypeScript types
npm run build        # compile TypeScript into dist/

docker compose up -d postgres redis   # start only PostgreSQL and Redis
docker compose ps                     # wait until both are (healthy)
```

Start only `postgres` and `redis` here: if the app containers are running too, the API port 3000 is already taken and two generators would publish at the same time (stop them with `docker compose stop detector generator api`).

Locally the services connect to `localhost:5433` (PostgreSQL) and `localhost:6379` (Redis) with the default password `fraud`. If you set a different `POSTGRES_PASSWORD`, pass it via `DATABASE_URL`:

```bash
export DATABASE_URL=postgres://fraud:<your-password>@localhost:5433/fraud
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

Stop the services with `Ctrl + C` and the containers with `docker compose down` (add `-v` to delete the data).

## Tech stack

TypeScript · Node.js · Express · Vitest · Redis Streams · PostgreSQL · Docker · GitHub Actions

## License

[MIT](LICENSE)