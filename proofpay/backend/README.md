# ProofPay Backend

Database schema, Express REST API, wallet sign-in flow, role guards, and EIP-712 attester signing service for ProofPay.

## Key Modules

- `prisma/schema.prisma` — PostgreSQL schema (`User`, `AuthNonce`, `Project`, `Feature`, `TestCheckSpec`, `TestReport`, `ChangeRequest`, `Dispute`, `SystemSettings`)
- `src/middleware/auth.ts`, `roles.ts`, `errors.ts` — Bearer JWT verification with live DB role lookup, RBAC guards, and safe error handling
- `src/routes/auth.ts` — Wallet nonce challenge (`GET /api/auth/nonce`), EIP-191 signature login (`POST /api/auth/verify`), and session lookup (`GET /api/auth/me`)
- `src/routes/users.ts` — Onboarding/profile updates, approved reviewer directory, and admin-only reviewer/pause controls
- `src/routes/projects.ts` — Agreement drafts, exact budget-sum validation, lock on dual acceptance, change requests, decline, and funding
- `src/routes/features.ts` — Developer submissions, runner-authenticated test reports with EIP-712 signing, payment release, and overdue reclaim
- `src/routes/disputes.ts` — Single-check dispute opening and assigned-reviewer-only resolution (`pay_developer` or `refund_client`)
- `src/routes/records.ts` — Privacy-safe public track records (aggregated counts and anonymized settlement references only)
- `src/services/attester.ts` — EIP-712 `TestResult` signer reading `ATTESTER_PRIVATE_KEY` strictly from `process.env`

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

## Security Notes

- Never commit `.env` or paste `ATTESTER_PRIVATE_KEY`, `JWT_SECRET`, or `TEST_RUNNER_SECRET` into source code or frontend variables.
- Admins can manage approved reviewers and pause *new* projects only — they cannot move escrowed funds or resolve disputes.
