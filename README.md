# ProofPay

Testnet-only freelance escrow platform. Clients lock the full project budget in a smart contract, and payment is released one feature at a time after agreed automated tests pass.

## Repository Structure

All source code lives inside [`proofpay/`](./proofpay/):

- `proofpay/frontend/` — Next.js 15 (App Router), TypeScript, Tailwind CSS v4, `ethers.js` (14 routes + `/images/...` assets)
- `proofpay/backend/` — Node.js, Express, TypeScript, Prisma, PostgreSQL (wallet sign-in, RBAC, REST API, EIP-712 attester signer)
- `proofpay/contracts/` — Solidity, Hardhat, OpenZeppelin (`ProofPayEscrow.sol`, `MockERC20.sol`, deploy script, 16 unit tests)
- `proofpay/test-runner/` — GitHub Actions automated test runner workflow and scripts
- `proofpay/e2e/` — One-command end-to-end run of the whole stack (`npm run e2e`) and the demo script
- `proofpay/docs/` — Specification documents (`SRS.pdf`), architecture notes, and deployment records

The root `package.json` delegates `dev`, `build`, `preview`, and `lint` directly to `proofpay/frontend` so the workspace preview stays wired to port `3000`.

## Quick Commands (from root)

```bash
npm run dev                         # Start ProofPay frontend (Next.js) on port 3000
npm run lint                        # Type-check proofpay/frontend (tsc --noEmit)
npm run build                       # Production build of proofpay/frontend
npm --prefix proofpay/contracts test  # Compile & run Hardhat contract tests
```

## Subproject Setup

- **Frontend:** `proofpay/frontend/` — `npm install && npm run dev`
- **Contracts:** `proofpay/contracts/` — `npm install && npx hardhat test`
- **Backend:** `proofpay/backend/` — copy `.env.example` to `.env`, then `npm install && npx prisma generate && npx prisma migrate dev && npm run dev`

## Run Modes

The frontend picks its data layer from `proofpay/frontend/.env.local` (see `.env.example`):

| Mode | Set | What you get |
| --- | --- | --- |
| Mock (default) | nothing | Everything in browser storage with demo accounts. No backend or wallet needed. |
| Backend | `NEXT_PUBLIC_DATA_MODE=backend` | Real API with wallet sign-in. The database is the record; no money moves. |
| Testnet | backend mode, plus escrow and token addresses | Money actions are real wallet transactions; the backend checks the chain before recording them. |

Testnet setup:

1. `cd proofpay/contracts && REVIEWERS=0x... npx hardhat run scripts/deploy.ts --network <net>`. This deploys the test token and escrow, approves the reviewers on-chain, and prints the env values.
2. Backend `.env`: `RPC_URL`, `ESCROW_CONTRACT_ADDRESS`, `CHAIN_ID`, `ATTESTER_PRIVATE_KEY` (matching the deployed attester), and `ADMIN_WALLETS` (the deployer, so it can approve reviewers and pause on-chain).
3. Frontend `.env.local`: the `NEXT_PUBLIC_*` values printed by the deploy script.

Agreement flow on testnet: both sides accept in the app → client registers the agreement on-chain → developer confirms on-chain → client gets test tokens and funds. Each feature then pays out on approval, after the review window, or by a reviewer's ruling.
