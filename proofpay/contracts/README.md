# ProofPay Smart Contracts

Hardhat + Solidity + OpenZeppelin implementation of the ProofPay escrow contract:

- `contracts/ProofPayEscrow.sol` — Escrow contract with EIP-712 signed test attestations, nonce replay protection, `ReentrancyGuard`, `Pausable` (new projects only), 5-day default review window, 3-day grace period, and strict admin isolation (no access to escrowed funds), and per-wallet public reputation counters (`getDeveloperRecord`, `getClientRecord`, `ReputationUpdated` event; SRS FR-8.1 to FR-8.4), and mutual early cancel: one side offers a split of the funds still locked with `proposeMutualCancel`, the other side accepts the same split with `acceptMutualCancel`, and the contract pays both and closes the project (SRS FR-6.3), and a reviewer timeout: if the reviewer has not ruled 7 days after `openDispute`, anyone may call `applyReviewerTimeout`, which pays the developer when every check had passed, or else returns the feature to `SubmittedFailed` once so the developer can fix and resubmit (SRS FR-7.7)
- `contracts/MockERC20.sol` — Test-only 6-decimal ERC-20 token for local tests
- `scripts/deploy.ts` — Hardhat deployment script
- `test/ProofPayEscrow.test.ts` — Unit tests covering every state transition and failure case

## Setup & Tests

```bash
npm install
npx hardhat compile
npx hardhat test
```

On Windows, if almost every test fails with "Invalid Chai property", the terminal's current folder starts with a lowercase drive letter (`c:\...`, as VS Code terminals often do). Node then loads `chai` twice under two spellings of the same path, and the Hardhat matchers attach to the wrong copy. `cd` to the folder with an uppercase drive letter (`cd C:\...\contracts`) and run the tests again.
