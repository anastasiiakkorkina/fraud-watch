# FraudWatch

Real-time fraud detection for bank transactions — a learning project on Docker, event streaming and CI/CD.

## The features

- Synthetic transaction generator with valid Austrian IBANs
- Rule-based fraud detector (large amounts, high velocity, new country, structuring)
- Live dashboard and REST API
- Fully containerized with Docker Compose
- CI/CD pipeline with GitHub Actions: tests, security scan, image publishing

## Tech stack

TypeScript · Node.js · Redis Streams · PostgreSQL · Docker · GitHub Actions