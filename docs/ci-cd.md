# CI/CD

Pipeline: [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) (GitHub Actions).

```
          ┌─▶ integration ───┐
test ─────┤                  ├─▶ publish   (main only)
          └─▶ security-scan ─┘
```

It runs on every pull request and every push to `main`. A new push cancels the previous run on the same branch.

## Jobs

| Job | What it does | Why |
|-----|--------------|-----|
| **test** | `npm run typecheck` and `npm test` | Fast and catches most mistakes. The other jobs start only if it passes. |
| **integration** | Starts the whole system with `docker compose up`, then checks `/health` and waits until `/api/stats` shows transactions and alerts | Proves that all services work together, which unit tests cannot show. |
| **security-scan** | Builds the image and scans it with Trivy; fails on HIGH/CRITICAL vulnerabilities that have a fix | No image with known, fixable vulnerabilities is published. |
| **publish** | Builds the image for `linux/amd64` and `linux/arm64` and pushes it to GHCR | Runs only on `main` and only if `integration` and `security-scan` passed. |

`integration` and `security-scan` run in parallel to save time.

## Published image

```bash
docker pull ghcr.io/anastasiiakkorkina/fraud-watch:latest
```

- `latest`: the current `main`
- `<short SHA>` (for example `f7a3622`): a fixed version for a specific commit

Two platforms, so the same image runs on Intel/AMD and on ARM (for example Apple Silicon).

## Security

- The workflow can only read the repository. Only `publish` may also write packages.
- Login to GHCR uses the built-in `GITHUB_TOKEN`; no personal tokens are stored.
- Nothing is published from pull requests.
- Trivy is pinned to an exact version (`0.77.0`), not `latest`. In March 2026 the `latest` Trivy image was briefly replaced by malware.
