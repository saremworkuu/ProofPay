# ProofPay Smart Contracts

Hardhat + Solidity + OpenZeppelin implementation of the ProofPay escrow contract:

- `contracts/ProofPayEscrow.sol` — Escrow contract with EIP-712 signed test attestations, nonce replay protection, `ReentrancyGuard`, `Pausable` (new projects only), 5-day default review window, 3-day grace period, and strict admin isolation (no access to escrowed funds), and per-wallet public reputation counters (`getDeveloperRecord`, `getClientRecord`, `ReputationUpdated` event; SRS FR-8.1 to FR-8.4), and mutual early cancel: one side offers a split of the funds still locked with `proposeMutualCancel`, the other side accepts the same split with `acceptMutualCancel`, and the contract pays both and closes the project (SRS FR-6.3), and a reviewer timeout: if the reviewer has not ruled 7 days after `openDispute`, anyone may call `applyReviewerTimeout`, which pays the developer when every check had passed, or else returns the feature to `SubmittedFailed` once so the developer can fix and resubmit (SRS FR-7.7)
- Also in the escrow contract:
  - The attester signature covers the hash of the full test report; the contract stores it in `reportHashes` (SRS 5.6 rule 4).
  - Changing the attester key takes two steps: `proposeAttester`, then `applyAttesterChange` after `ATTESTER_CHANGE_DELAY` (2 days). `cancelAttesterChange` stops it. Everyone can see the pending key during the wait (SRS 9).
  - Platform fee: `setPlatformFee(bps, recipient)`, capped at 5% (`MAX_PLATFORM_FEE_BPS`), taken from developer payouts only. Each project keeps the fee it was created with (SRS 5.6 rule 6).
  - Dispute fee: `setDisputeFee(bps)`, capped at 10%. A client opening a dispute pays it; it goes to the developer if the developer is paid, back to the client if refunded, on reviewer timeout, or on mutual cancel (FR-7.9).
  - Deadline extension: the developer calls `requestDeadlineExtension`, the client answers with `respondDeadlineExtension` (FR-6.4).
- `scripts/attester.ts` — `ACTION=status|propose|apply|cancel` with `ESCROW_CONTRACT_ADDRESS` and `NEW_ATTESTER`, to rotate the attester key
- `contracts/MockERC20.sol` — Test-only 6-decimal ERC-20 token for local tests
- `scripts/deploy.ts` — Hardhat deployment script
- `test/ProofPayEscrow.test.ts` — Unit tests covering every state transition and failure case

## Deploying to Sepolia

The `sepolia` network appears only when `SEPOLIA_RPC_URL` and `DEPLOYER_PRIVATE_KEY` are set in the environment (never commit them). Optional: `TOKEN_ADDRESS`, `ATTESTER_ADDRESS`, `DISPUTE_FEE_BPS` (default 200), `PLATFORM_FEE_BPS` (default 0) and `FEE_RECIPIENT`.

```bash
npx hardhat run scripts/deploy.ts --network sepolia
```

Then put the printed addresses in the backend `.env` (`ESCROW_CONTRACT_ADDRESS`, `RPC_URL`, `CHAIN_ID=11155111`) and the frontend `.env.local` (`NEXT_PUBLIC_*`).

## Setup & Tests

```bash
npm install
npx hardhat compile
npx hardhat test
```

On Windows, if almost every test fails with "Invalid Chai property", the terminal's current folder starts with a lowercase drive letter (`c:\...`, as VS Code terminals often do). Node then loads `chai` twice under two spellings of the same path, and the Hardhat matchers attach to the wrong copy. `cd` to the folder with an uppercase drive letter (`cd C:\...\contracts`) and run the tests again.
