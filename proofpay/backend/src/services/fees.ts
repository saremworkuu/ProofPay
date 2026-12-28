import { Prisma } from '@prisma/client';
import { isChainEnabled, readChainSettings, type ChainSettings } from './chain';

/**
 * Fees (SRS 5.6 rule 6, FR-7.9, NFR-9). The contract is the source of truth in
 * chain mode; without a chain the same defaults as the deploy script apply.
 * A project keeps the fees it was agreed with.
 */

export interface FeeTerms {
  platformFeeBps: number;
  disputeFeeBps: number;
}

export function defaultFeeTerms(): FeeTerms {
  const num = (v: string | undefined, d: number) => (v && /^\d+$/.test(v.trim()) ? Number(v.trim()) : d);
  return {
    platformFeeBps: Math.min(num(process.env.PLATFORM_FEE_BPS, 0), 500),
    disputeFeeBps: Math.min(num(process.env.DISPUTE_FEE_BPS, 200), 1000),
  };
}

export async function currentFeeTerms(): Promise<FeeTerms> {
  if (!isChainEnabled()) return defaultFeeTerms();
  const s = await readChainSettings();
  return { platformFeeBps: s.platformFeeBps, disputeFeeBps: s.disputeFeeBps };
}

/** Same rounding as the contract: amount * bps / 10000, rounded down to token units (6 decimals). */
export function feeOf(amount: Prisma.Decimal | string, bps: number): Prisma.Decimal {
  return new Prisma.Decimal(amount).mul(bps).div(10_000).toDecimalPlaces(6, Prisma.Decimal.ROUND_DOWN);
}

export type PublicChainSettings =
  | ({ chainEnabled: true } & ChainSettings)
  | ({ chainEnabled: false; maxPlatformFeeBps: number; maxDisputeFeeBps: number } & FeeTerms);

export async function publicChainSettings(): Promise<PublicChainSettings> {
  if (!isChainEnabled()) return { chainEnabled: false, ...defaultFeeTerms(), maxPlatformFeeBps: 500, maxDisputeFeeBps: 1000 };
  return { chainEnabled: true, ...(await readChainSettings()) };
}
