# ProofPay Smart Contracts

Hardhat + Solidity + OpenZeppelin implementation of the ProofPay escrow contract:

- `contracts/ProofPayEscrow.sol` — Escrow contract with EIP-712 signed test attestations, nonce replay protection, `ReentrancyGuard`, `Pausable` (new projects only), 5-day default review window, 3-day grace period, and strict admin isolation (no access to escrowed funds)
- `contracts/MockERC20.sol` — Test-only 6-decimal ERC-20 token for local tests
- `scripts/deploy.ts` — Hardhat deployment script
- `test/ProofPayEscrow.test.ts` — Unit tests covering every state transition and failure case

## Setup & Tests

```bash
npm install
npx hardhat compile
npx hardhat test
```
