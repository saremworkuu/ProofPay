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
| Records | Project Completed, escrow empty, developer record shows 3 paid and 1 dispute won, with no private project details; the contract's own counters went up by exactly the story's outcomes (developer: 3 delivered, 3 paid, 1 dispute won; client: 1 funded, 2 paid on time, 1 dispute opened and lost) | FR-8.1 to FR-8.4 |
| Early cancel | A second project (150) is funded; the developer offers 40 on-chain and the backend checks the offer (an offer not made on-chain, or a different split, is refused); the client accepts; the contract pays exactly 40 to the developer and 110 back; both features close | FR-6.3 |
| Notifications | Each person got the events that concern them (developer: invitation, funding, test results, dispute, decision, payment; client: agreement, submission, test results, decision, but not their own dispute; reviewer: invitation and dispute); mark all as read works; only the client, who turned email on, was emailed | FR-9.1, FR-9.2 |
| Reviewer timeout | A third project (60) passes its check and the client disputes it; applying the fallback early is refused; the chain clock moves 7 days forward; the developer applies the fallback, the backend relays `applyReviewerTimeout`, and the contract pays exactly 60 | FR-7.7 |
| Reviewer history | The reviewer's public record lists one ruling and one missed deadline, with no check names, reasons or notes | FR-7.8 |
| Fees and attester | The contract's fees, caps and attester are public; the client paid the 2% dispute fee when disputing, and it went to the developer (product list) or back to the client (reviewer timeout) | SRS 5.6 rule 6, FR-7.9, Sec 9 |
| Signed reports | The report hash recorded on-chain matches the stored full report, which re-hashes to the same value; it is not shown without signing in; a report changed after hashing is refused | SRS 3, 5.6 rule 4 |
| Deadline extension | A fourth project (40): the developer asks for a later deadline on-chain, the client accepts, and the new date is on-chain and in the app | FR-6.4 |
| Ended early on the record | The early-cancel split (40 / 110) appears on both public records without project details | FR-6.3, FR-8 |
| GitHub link | Through a stand-in GitHub server: a wrong state is refused, a bad code fails, the developer links @daniel-ortiz, another wallet can't link the same account, and the public record shows it | FR-1.5 |
| Delete profile data | The client clears their profile and notifications; settled records stay | SRS 6.3 |

The reviewer timeout act moves the chain clock forward and puts it back afterwards (`evm_snapshot` / `evm_revert`). Other time-based rules (release after the review window, reclaim after deadline plus grace) also need the chain clock moved forward. The contract tests cover them (`../contracts`, AT-5 and AT-8).

## Demo script (about 5 minutes)

1. **Problem (30 s).** Freelancers finish work and don't get paid; clients pay for unfinished work. Milestones are vague, and a company settles disputes.
2. **Agreement (1 min).** Show the project: 3 small features, each with a price and named checks. Both sides accept, and the terms lock. That fingerprint is now on-chain.
3. **Escrow (30 s).** The client deposits 300 test tokens. The contract holds the money, not ProofPay; admins can't touch it.
4. **Work gets paid (1.5 min).** The developer submits a commit, and the agreed tests run on the exact commit. Login passes, and the client approves: 80 paid instantly. Checkout fails one check, and both sides see the same report; its 120 stays locked until the fix passes.
5. **Dispute (1 min).** The client disputes one named check on the product list. The reviewer judges only that check against the agreement, so a new request becomes a new feature, not a reason to withhold pay.
6. **Trust (30 s).** Public records show delivery and payment history with no private details. The "Recorded on the blockchain" panel is read straight from the contract, so it moves with the wallet and nobody has to trust our server for it. Testnet only (see SRS 2.7 legal note).

**Backup recording:** `npm run e2e` prints the whole story with real transaction results. Record the terminal as a fallback in case the live demo fails.

## Web app on the same stack

Run `npm run e2e -- --keep` and copy the printed `NEXT_PUBLIC_*` lines into `../frontend/.env.local`. Then run `npm run dev` in `../frontend`, add the local network (`http://127.0.0.1:8545`, chain 31337) to MetaMask, and import the Hardhat test keys the story uses (listed in `story.ts`). These keys are public and only for the local chain; never send real funds to them.

## Browser click-through (`npm run ui`)

`ui.ts` drives the real web app in Chrome (through `playwright-core`; it uses your installed Chrome, Edge or Chromium, so no browser download is needed). It plays both sides of one project in two browser windows. A small wallet stub stands in for MetaMask: it signs with the local Hardhat accounts #5 (client) and #6 (developer), so every signature and transaction is real and is checked by the backend and the contract.

1. `npm run e2e -- --keep`. Leave it running.
2. In `../frontend`, start the app in testnet mode with the printed `NEXT_PUBLIC_*` values: `npm run dev`.
3. In this folder, run `npm run ui`. Set `WEB_URL` if the app is not on `http://localhost:3000`.

Steps covered: wallet sign-in and onboarding, creating the project through the form, the developer accepting it, registering and confirming on-chain, test tokens, depositing 450, submitting a commit (the script runs the test runner locally, as the GitHub workflow would), the page updating with the signed report, approving, the on-chain payout of exactly 450 to the developer, ending the project early through the "End the project early by agreement" panel (the developer offers 120 of the 300 still locked for the second feature, the client accepts, and the contract pays exactly 120 and 180), the public record page, the notification bell (unread count, the payment and early-end notifications, mark all as read), a feature template ("Login" adds a feature with three checks), and switching the interface to Amharic and back. Screenshots of each step go to `ui-shots/`; if a step fails, a `NN-FAILED.png` screenshot is saved along with any on-screen error. You can rerun it against the same stack, because each run creates a new project.
