# ProofPay Test Runner

Runs a feature's locked checks against the developer's submitted commit and hands the result to the backend, which signs it as the attester (SRS FR-4.2 to FR-4.5).

This folder is meant to be the root of a separate runner repository that ProofPay controls. The workflow lives there, not in the developer's repo, so a developer cannot change how their work is tested.

## Flow

```
developer submits ──► backend POST /features/:id/submit ──► workflow_dispatch
                                                              │
  verify  (has secret, no dev code)   GET /features/:id/spec, recompute spec hash, refuse on mismatch
  test    (no secrets)                checkout exact commit, run each check in a no-network container
  report  (has secret, no dev code)   re-check report hash, POST /features/:id/report
                                                              │
backend re-hashes the full report, stores it, checks it against the locked checks, derives pass/fail, signs EIP-712 TestResult (with the report hash)
```

| Script | Step |
| --- | --- |
| `scripts/verify-tests.ts` | Fetch locked spec, recompute `specHash`, confirm repo and commit match the submission |
| `scripts/run-checks.ts` | Install dependencies, then run every check in Docker (`--network none`, 2 GB, 2 CPUs, 512 PIDs, 10 min timeout) |
| `scripts/build-report.ts` | One result per locked check (a missing result counts as failed), deterministic `reportHash`, job summary table |
| `scripts/send-result.ts` | Re-verify `reportHash`, post the full report with nonce `runId * 1000 + attempt` so a run is never recorded twice |

## Setup

1. Push this folder to its own GitHub repository.
2. In that repository, add secret `TEST_RUNNER_SECRET` (same value as the backend's) and variable `PROOFPAY_API_URL` (the backend's public URL).
3. In the backend `.env`, set `GITHUB_RUNNER_REPO=owner/name` and `GITHUB_DISPATCH_TOKEN` (fine-grained token, Actions read and write on that repository only).

If dispatch isn't configured, submission still works. The response includes `testRun.dispatched: false`, and you can start the workflow by hand from the Actions tab.

## Local run

```bash
npm install --include=dev
npm test                 # unit tests
export PROOFPAY_API_URL=http://localhost:4000 TEST_RUNNER_SECRET=...
npx tsx scripts/verify-tests.ts --project <id> --feature <id>
npx tsx scripts/run-checks.ts --target ../path/to/checkout --sandbox none   # or --sandbox docker
npx tsx scripts/build-report.ts --resolved-commit <full sha>
npx tsx scripts/send-result.ts
```

## Limits (MVP)

- **JavaScript first.** The default image is `node:20-bookworm`. Other stacks need a different `image` input.
- **Public repos only.** Private repos need a GitHub App token (FR-1.5 follow-up).
- **The fingerprint covers check commands, not test file contents.** `specHash` is computed from each check's name, description and command. A developer who controls the repo can still edit the test file a command runs. Fully closing FR-4.3/AT-9 needs a hash of the test files, stored when the agreement is locked and checked by `verify-tests.ts`.
- **The attester is trusted** to run the workflow honestly. This is the stated main trust assumption in SRS section 3.
