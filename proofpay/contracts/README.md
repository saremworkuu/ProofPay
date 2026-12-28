# ProofPay Smart Contracts

Hardhat + Solidity + OpenZeppelin implementation of the ProofPay escrow contract:

- `contracts/ProofPayEscrow.sol` — Escrow contract with EIP-712 signed test attestations, nonce replay protection, `ReentrancyGuard`, `Pausable` (new projects only), 5-day default review window, 3-day grace period, and strict admin isolation (no access to escrowed funds), and per-wallet public reputation counters (`getDeveloperRecord`, `getClientRecord`, `ReputationUpdated` event; SRS FR-8.1 to FR-8.4)
- `contracts/MockERC20.sol` — Test-only 6-decimal ERC-20 token for local tests
- `scripts/deploy.ts` — Hardhat deployment script
- `test/ProofPayEscrow.test.ts` — Unit tests covering every state transition and failure case

## Setup & Tests

```bash
npm install
npx hardhat compile
npx hardhat test
```

If your shell sets `NODE_ENV=production`, the Hardhat toolbox skips its test matchers and almost every test fails with "Invalid Chai property". Run the tests with `NODE_ENV` unset (for example `env -u NODE_ENV npx hardhat test`).
