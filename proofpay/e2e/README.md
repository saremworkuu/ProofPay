# ProofPay End-to-End Run and Demo

Runs the whole system together on your machine: the escrow contract on a local chain, Postgres, the backend (with chain checks on), and the real test-runner scripts against a real git repo. Everything is local and uses valueless test tokens.

## Run it

```bash
# once: install each package
(cd ../contracts && npm install)
(cd ../backend && npm install && npx prisma generate)
(cd ../test-runner && npm install --include=dev)
npm install

npm run e2e            # start everything, play the story, stop everything
npm run e2e -- --keep  # same, then leave the stack running for the web app
```

No Postgres install is needed: `db.ts` runs PGlite (Postgres compiled to WASM) behind a normal Postgres port (5433). Use it for everyday development too: `npx tsx db.ts --dir ./.pgdata` keeps the data between runs.

## What the story proves

It follows SRS Appendix A (an online shop with a 300-token budget). Each person acts with their own wallet, as they would in the web app.

| Step | What happens | Checks |
| --- | --- | --- |
| Sign in | Every role signs a login message; there are no passwords | FR-1.1, FR-1.3 |
| Agreement | Client creates 3 features with checks; the developer accepts; editing is then refused | FR-2.6, FR-2.7 |
| On-chain | Client registers the agreement, the backend confirms it matches the locked terms, the developer confirms | FR-2.6, FR-3.2 |
| Fund | Contract holds exactly 300 | AT-1 |
| Login (80) | Runner passes all 3 checks, the result is relayed on-chain, the client approves, the developer gets exactly 80 | AT-2, AT-4 |
| Checkout (120) | First commit fails "Cart total is correct"; the feature stays locked and can't be paid; the fix passes and is approved | AT-3 |
| Product list (100) | Passes; the client disputes one named check; only that feature freezes; the reviewer rules "pay developer" | AT-6, FR-7 |
| Records | Project Completed, escrow empty, developer record shows 3 paid and 1 dispute won, with no private project details | FR-8 |

Time-based rules (release after the review window, reclaim after deadline plus grace) need the chain clock moved forward. The contract tests cover them (`../contracts`, AT-5 and AT-8).

## Demo script (about 5 minutes)

1. **Problem (30 s).** Freelancers finish work and don't get paid; clients pay for unfinished work. Milestones are vague, and a company settles disputes.
2. **Agreement (1 min).** Show the project: 3 small features, each with a price and named checks. Both sides accept, and the terms lock. That fingerprint is now on-chain.
3. **Escrow (30 s).** The client deposits 300 test tokens. The contract holds the money, not ProofPay; admins can't touch it.
4. **Work gets paid (1.5 min).** The developer submits a commit, and the agreed tests run on the exact commit. Login passes, and the client approves: 80 paid instantly. Checkout fails one check, and both sides see the same report; its 120 stays locked until the fix passes.
5. **Dispute (1 min).** The client disputes one named check on the product list. The reviewer judges only that check against the agreement, so a new request becomes a new feature, not a reason to withhold pay.
6. **Trust (30 s).** Public records show delivery and payment history with no private details. Testnet only (see SRS 2.7 legal note).

**Backup recording:** `npm run e2e` prints the whole story with real transaction results. Record the terminal as a fallback in case the live demo fails.

## Web app on the same stack

Run `npm run e2e -- --keep` and copy the printed `NEXT_PUBLIC_*` lines into `../frontend/.env.local`. Then run `npm run dev` in `../frontend`, add the local network (`http://127.0.0.1:8545`, chain 31337) to MetaMask, and import the Hardhat test keys the story uses (listed in `story.ts`). These keys are public and only for the local chain; never send real funds to them.
