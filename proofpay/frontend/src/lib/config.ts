/**
 * Runtime mode, from NEXT_PUBLIC_* env vars (see .env.example).
 *
 *   mock     (default) everything lives in browser localStorage with demo
 *            accounts. No backend or wallet needed; good for an offline demo.
 *   backend  talks to the ProofPay API with wallet sign-in. If an escrow
 *            contract address is also set, money actions are real wallet
 *            transactions on the testnet and the backend verifies them.
 */
const ZERO = '0x0000000000000000000000000000000000000000';

export const DATA_MODE: 'mock' | 'backend' =
  process.env.NEXT_PUBLIC_DATA_MODE === 'backend' ? 'backend' : 'mock';

export const IS_BACKEND = DATA_MODE === 'backend';

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');

export const CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? 11155111);

export const ESCROW_ADDRESS = process.env.NEXT_PUBLIC_ESCROW_CONTRACT_ADDRESS ?? ZERO;

export const TOKEN_ADDRESS = process.env.NEXT_PUBLIC_TOKEN_ADDRESS ?? ZERO;

/** Real on-chain escrow: backend mode plus deployed contract and token. */
export const CHAIN_ENABLED =
  IS_BACKEND &&
  /^0x[0-9a-fA-F]{40}$/.test(ESCROW_ADDRESS) &&
  ESCROW_ADDRESS !== ZERO &&
  /^0x[0-9a-fA-F]{40}$/.test(TOKEN_ADDRESS) &&
  TOKEN_ADDRESS !== ZERO;
