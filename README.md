# ProofPay

Testnet-only freelance escrow platform. Clients lock the full project budget in a smart contract, and payment is released one feature at a time after agreed automated tests pass.

## Repository Structure

All source code lives inside [`proofpay/`](./proofpay/):

- `proofpay/frontend/` — Next.js 15 (App Router), TypeScript, Tailwind CSS v4, `ethers.js` (14 routes + `/images/...` assets)
- `proofpay/backend/` — Node.js, Express, TypeScript, Prisma, PostgreSQL (wallet sign-in, RBAC, REST API, EIP-712 attester signer)
- `proofpay/contracts/` — Solidity, Hardhat, OpenZeppelin (`ProofPayEscrow.sol`, `MockERC20.sol`, deploy script, 14 unit tests)
- `proofpay/test-runner/` — GitHub Actions automated test runner workflow and scripts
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
