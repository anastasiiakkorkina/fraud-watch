# FraudWatch

Real-time fraud detection for bank transactions — a learning project on Docker, event streaming and CI/CD.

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

## Synthetic data

No real customer data is used. The generator creates:

- customer accounts with **valid Austrian IBANs** (ISO 13616 check digits),
- mostly ordinary payments (groceries, transport, restaurants, ...) with realistic amounts,
- occasionally a **suspicious pattern** — a large transfer, a burst of payments, a payment from a distant country, or structured deposits — so the detector can be verified end to end.

## Project structure

```
src/
├── shared/
│   ├── iban.ts        # IBAN validation, generation and masking
│   
├── detector/
│   └── rules.ts       # fraud rules (pure functions)
    └── types.ts       # Transaction and Alert data types
└── generator/
    └── fake.ts        # synthetic transaction generator
tests/
├── iban.test.ts
├── rules.test.ts
└── generator.test.ts  # generator + rules together: every injected pattern must be detected
```

## Development

Requirements: Node.js 22+

```bash
npm install          # install dependencies
npm test             # run unit tests
npm run typecheck    # check TypeScript types
```

Tests use a **seeded random generator**, so results are identical on every run.

## Tech stack

TypeScript · Node.js · Vitest · Redis Streams · PostgreSQL · Docker · GitHub Actions

## License

[MIT](LICENSE)