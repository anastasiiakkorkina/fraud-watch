# Architecture

## Components

```
generator ──▶ Redis Stream ──▶ detector ──▶ PostgreSQL ◀── api ◀── dashboard
```

| Component    | What it does |
|--------------|--------------|
| `generator`  | creates synthetic transactions and publishes them to the Redis Stream |
| Redis Stream | queue between generator and detector; keeps a message until the detector acknowledges it |
| `detector`   | reads the stream, applies the fraud rules, stores transactions and alerts in PostgreSQL |
| PostgreSQL   | stores transactions and alerts |
| `api`        | read-only HTTP API over PostgreSQL; also serves the dashboard |
| `dashboard`  | web page that asks the API for new data every 3 seconds |

`generator`, `detector` and `api` are built from one Docker image and differ only in the start command.

## Data flow

1. `generator` publishes a transaction to the stream (`XADD`).
2. `detector` reads it (`XREADGROUP`) and loads the account's transactions from the last 24 hours.
3. The fraud rules check the transaction and return alerts (or none).
4. The transaction and its alerts are saved in one database transaction.
5. Only after saving, the detector acknowledges the message (`XACK`).
6. The dashboard calls the API, and the API reads from PostgreSQL.

## Data model

Schema: [`db/init.sql`](../db/init.sql).

- **`transactions`**: one row per payment (`id` UUID, account IBAN, amount, merchant, country, time).
- **`alerts`**: one row per rule that fired, linked to its transaction (`transaction_id`, rule, severity, reason).

One transaction can have zero or more alerts.

## Design decisions

| Decision | Why |
|----------|-----|
| **Redis Streams with a consumer group**, not Pub/Sub | Pub/Sub loses messages when the detector is down. A stream keeps them until they are acknowledged. |
| **`XACK` only after saving** | If saving fails, the message is not lost and can be processed again. |
| **Rules are pure functions** (no database, no network) | Easy to understand and fast to test without Redis or PostgreSQL. |
| **Transaction and alerts saved together** (`BEGIN` / `COMMIT`) | There is never an alert without its transaction. |
| **`ON CONFLICT (id) DO NOTHING`** | A message processed twice does not create a second transaction. |
| **`NUMERIC(12,2)` for money** | Floating-point numbers are not exact for money. |
| **Masked IBANs** in logs and API (`AT07 **** **** 3369`) | IBANs are personal data. |
| **Parameterized SQL** (`$1, $2, ...`) | Prevents SQL injection. |
| **Generic API errors** (`internal error`) | Internal details are logged on the server, not shown to the client. |
| **Settings from environment variables** | The same code runs locally, in Docker and in CI. |
| **API reads only from PostgreSQL** | The API does not depend on Redis or the detector. |
| **One image for three services** | One build and one security scan instead of three. |

## Known limitations

- **Pending messages after the container is recreated.** The consumer name is the container's hostname. After `docker compose up --build`, the new container has a new name and does not pick up the old container's unacknowledged messages. A plain `restart` works.
- **Duplicate alerts.** If the same message is processed twice, the transaction is not duplicated, but its alerts are.
- **A broken message blocks startup.** A message that always fails (for example invalid JSON) is read again and again on startup, and the detector does not move on.
- **24-hour history.** `NEW_COUNTRY` means "not used in the last 24 hours", not "never".
