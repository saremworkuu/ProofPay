# ProofPay Test Runner

Automated test execution service and GitHub Actions workflow for running agreed checks against submitted commits.

## Layout

- `.github/workflows/run-tests.yml` — Workflow entry point
- `scripts/verify-tests.ts` — Validate locked check definitions
- `scripts/build-report.ts` — Format structured pass/fail report
- `scripts/send-result.ts` — Send signed report back to the backend

## Execution Rules

- Pull the exact submitted Git commit hash from the agreed repository.
- Run only the agreed, named test checks locked before project acceptance.
- Produce a signed, deterministic test report containing each check name, pass/fail status, duration, and log summary.
- Keep execution sandboxed with strict network, memory, and runtime limits.
