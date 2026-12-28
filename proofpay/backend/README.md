# ProofPay Backend

Database schema, Express REST API, wallet sign-in flow, role guards, and EIP-712 attester signing service for ProofPay.

## Key Modules

- `prisma/schema.prisma` — PostgreSQL schema (`User`, `AuthNonce`, `Project`, `Feature`, `TestCheckSpec`, `TestReport`, `ChangeRequest`, `Dispute`, `Notification`, `SystemSettings`)
- `src/middleware/auth.ts`, `roles.ts`, `errors.ts` — Bearer JWT verification with live DB role lookup, RBAC guards, and safe error handling
- `src/routes/auth.ts` — Wallet nonce challenge (`GET /api/auth/nonce`), EIP-191 signature login (`POST /api/auth/verify`), and session lookup (`GET /api/auth/me`)
- `src/routes/users.ts` — Onboarding/profile updates, approved reviewer directory, and admin-only reviewer/pause controls
- `src/routes/projects.ts` — Agreement drafts, exact budget-sum validation, lock on dual acceptance, change requests, decline, and funding
- `src/routes/features.ts` — Developer submissions, runner-authenticated test reports with EIP-712 signing, payment release, and overdue reclaim
- `src/routes/disputes.ts` — Single-check dispute opening and assigned-reviewer-only resolution (`pay_developer` or `refund_client`). If the reviewer has not decided 7 days after the dispute opened, `POST /api/disputes/:id/timeout` (client, developer or admin) applies the fallback: pay the developer when every check had passed, otherwise return the feature to "tests failed" so the developer can fix and resubmit; that second case happens once per feature (SRS FR-7.7)
- `src/routes/records.ts` — Privacy-safe public track records (aggregated counts and anonymized settlement references only), including a reviewer's decision history: outcomes, missed deadlines and time to decide, without check names, reasons or notes (SRS FR-7.8)
- `src/routes/notifications.ts`, `src/services/notifications.ts`, `src/services/email.ts` — In-app notifications for every SRS FR-9.1 event (`GET /api/notifications`, `POST /api/notifications/read`), also emailed when the user turned email on and did not switch that kind off on their profile (FR-9.2). Set `EMAIL_PROVIDER` (`console` or `resend`); unset sends no email
- `src/services/sweeper.ts` — Runs every `SWEEP_INTERVAL_MS` (default 10 minutes, `0` turns it off): warns both sides 24 hours before a review window ends, and applies the reviewer timeout fallback to disputes older than 7 days
- `src/services/attester.ts` — EIP-712 `TestResult` signer reading `ATTESTER_PRIVATE_KEY` strictly from `process.env`. The signature covers the report hash, so the contract records which report the result came from (SRS 5.6 rule 4)
- `src/services/storage.ts`, `src/routes/reports.ts` — Full test reports stored under their keccak256 hash, on disk or pinned to IPFS (`REPORT_STORAGE`). `GET /api/reports/:reportHash` returns one to the project's client, developer, reviewer or an admin. A report whose hash does not match its contents is refused (SRS 3)
- `src/services/fees.ts`, `src/routes/settings.ts` — Platform fee and dispute fee terms (`PLATFORM_FEE_BPS`, `DISPUTE_FEE_BPS`), copied onto each new project. `GET /api/settings/chain` shows the contract's fees, caps and attester, including a pending attester change (SRS 5.6 rule 6, FR-7.9, Sec 9)
- Deadline extensions (FR-6.4): `POST /api/projects/:id/features/:featureId/extension` (developer asks for a later date) and `.../extension/respond` with `{accept}` (client). With the chain on, both are checked against the contract
- GitHub link (FR-1.5): `POST /api/users/me/github/start`, `POST /api/users/me/github/callback`, `DELETE /api/users/me/github`. Uses GitHub OAuth with no scopes; the token is not stored
- Delete profile data (SRS 6.3): `DELETE /api/users/me/profile` clears name, bio, skills, GitHub, email and notifications. On-chain history and settled project records stay, because the contract cannot forget them

## Setup & Local Run

```bash
cp .env.example .env
# Fill in DATABASE_URL, JWT_SECRET, ESCROW_CONTRACT_ADDRESS, ATTESTER_PRIVATE_KEY, TEST_RUNNER_SECRET
npm install
npx prisma generate
npx prisma migrate dev --name init
npm run dev
```

Run tests:

```bash
npm test
```

## Deploying to Render (with PostgreSQL)

### One-click blueprint (recommended)

`render.yaml` at the repo root creates the backend and a Postgres database. In Render: **New → Blueprint**, pick this repo, then fill in `ADMIN_WALLETS` and `ATTESTER_PRIVATE_KEY` when asked. Make an attester key with `node -e "console.log(require('ethers').Wallet.createRandom().privateKey)"`. Migrations run on every start. Then, in Vercel, set `NEXT_PUBLIC_DATA_MODE=backend` and `NEXT_PUBLIC_API_URL` to the Render URL, and redeploy.

It starts without the blockchain. To turn on the Sepolia escrow later, set `RPC_URL`, `ESCROW_CONTRACT_ADDRESS` (and optionally `RELAYER_PRIVATE_KEY`) in Render, plus `NEXT_PUBLIC_ESCROW_CONTRACT_ADDRESS` and `NEXT_PUBLIC_TOKEN_ADDRESS` in Vercel. The attester key must then be the one the contract was deployed with.

### Manual setup (without the blueprint)

1. **Create a PostgreSQL database** in Render (New → PostgreSQL) and copy its **Internal Database URL** (or link it to your web service).
2. **Create a Web Service** connected to this repository:
   - **Root Directory:** `proofpay/backend`
   - **Runtime:** Node
   - **Build Command:** `npm install && npx prisma generate && npm run build`
   - **Start Command:** `npx prisma migrate deploy && npm start`
3. **Set Environment Variables** in the Render dashboard:

   | Variable | Description |
   | --- | --- |
   | `DATABASE_URL` | Connection string from your Render PostgreSQL add-on |
   | `JWT_SECRET` | Strong random secret used to sign session JWTs |
   | `CHAIN_ID` | Target testnet chain ID (e.g. `11155111` for Sepolia) |
   | `RPC_URL` | JSON-RPC URL for the target testnet |
   | `ESCROW_CONTRACT_ADDRESS` | Deployed `ProofPayEscrow` contract address |
   | `ATTESTER_PRIVATE_KEY` | Private key of the EIP-712 `TestResult` attester (keep secret) |

   Also recommended for production (see `.env.example`):
   - `NODE_ENV=production`
   - `CORS_ORIGIN` — your deployed Vercel frontend URL (e.g. `https://your-app.vercel.app`)
   - `TEST_RUNNER_SECRET` — shared secret for `test-runner` report callbacks
   - `ADMIN_WALLETS` — comma-separated admin wallet addresses
   - `APP_URL` — frontend URL used in notification emails

## Security Notes

- Never commit `.env` or paste `ATTESTER_PRIVATE_KEY`, `JWT_SECRET`, or `TEST_RUNNER_SECRET` into source code or frontend variables.
- Admins can manage approved reviewers and pause *new* projects only — they cannot move escrowed funds or resolve disputes.
