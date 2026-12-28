/**
 * Wallet transactions against ProofPayEscrow (used only when CHAIN_ENABLED).
 * Every money action is signed by the user's own wallet; the backend then
 * checks the chain before it records anything (SRS 5.6, FR-3.5).
 */
import { BrowserProvider, Contract, Interface, id as keccakId, parseUnits, type Eip1193Provider } from 'ethers';
import { CHAIN_ID, ESCROW_ADDRESS, TOKEN_ADDRESS } from './config';
import { PROOFPAY_ESCROW_ABI } from './contract';
import { getWalletErrorMessage } from './wallet';

const ERC20_ABI = [
  'function decimals() view returns (uint8)',
  'function balanceOf(address owner) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function mint(address to, uint256 amount)',
] as const;

const ESCROW_VIEW_ABI = [
  'function getProject(uint256 projectId) view returns (tuple(address client, address developer, address reviewer, address token, uint256 budget, uint256 reviewWindow, uint256 featureCount, uint256 settledCount, bool clientAccepted, bool developerAccepted, uint8 state))',
] as const;

export const CHAIN_PROJECT_STATES = ['Draft', 'Agreed', 'Funded', 'Active', 'Completed', 'Cancelled'] as const;
export type ChainProjectState = (typeof CHAIN_PROJECT_STATES)[number];

function ethereum(): Eip1193Provider {
  const eth = (window as unknown as { ethereum?: Eip1193Provider }).ethereum;
  if (!eth) throw new Error('A browser wallet (e.g. MetaMask) is needed for on-chain actions.');
  return eth;
}

async function signerFor(expectedWallet: string) {
  const eth = ethereum();
  const provider = new BrowserProvider(eth);
  const network = await provider.getNetwork();
  if (Number(network.chainId) !== CHAIN_ID) {
    try {
      await eth.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: `0x${CHAIN_ID.toString(16)}` }],
      });
    } catch {
      throw new Error(`Switch your wallet to chain ${CHAIN_ID} (the ProofPay testnet) and try again.`);
    }
  }
  const signer = await new BrowserProvider(eth).getSigner();
  const address = await signer.getAddress();
  if (address.toLowerCase() !== expectedWallet.toLowerCase()) {
    throw new Error(
      `Your wallet is on ${address}, but you are signed in as ${expectedWallet}. Switch accounts in your wallet.`
    );
  }
  return signer;
}

/** Sends a tx, waits for one confirmation, returns its hash. Errors are made readable. */
async function send(label: string, fn: () => Promise<{ hash: string; wait: () => Promise<unknown> }>) {
  try {
    const tx = await fn();
    await tx.wait();
    return tx.hash;
  } catch (err) {
    const reason = (err as { reason?: string; shortMessage?: string }).reason ??
      (err as { shortMessage?: string }).shortMessage;
    throw new Error(`${label} failed: ${reason ?? getWalletErrorMessage(err)}`);
  }
}

async function escrowFor(wallet: string) {
  return new Contract(ESCROW_ADDRESS, PROOFPAY_ESCROW_ABI, await signerFor(wallet));
}

async function tokenDecimals(): Promise<number> {
  const provider = new BrowserProvider(ethereum());
  return Number(await new Contract(TOKEN_ADDRESS, ERC20_ABI, provider).decimals());
}

export async function toTokenUnits(amount: number | string): Promise<bigint> {
  return parseUnits(String(amount), await tokenDecimals());
}

export async function readChainProjectState(onChainProjectId: string): Promise<ChainProjectState> {
  const provider = new BrowserProvider(ethereum());
  const p = await new Contract(ESCROW_ADDRESS, ESCROW_VIEW_ABI, provider).getProject(BigInt(onChainProjectId));
  return CHAIN_PROJECT_STATES[Number(p.state)];
}

export async function createProjectOnChain(
  wallet: string,
  input: {
    developer: string;
    reviewer: string;
    budget: number;
    reviewWindowDays: number;
    features: Array<{ price: number; deadline: string; specHash: string }>;
  }
): Promise<{ txHash: string; onChainProjectId: string }> {
  const decimals = await tokenDecimals();
  const escrow = await escrowFor(wallet);
  const featureInputs = input.features.map((f) => ({
    price: parseUnits(String(f.price), decimals),
    deadline: BigInt(Math.floor(new Date(f.deadline).getTime() / 1000)),
    specHash: f.specHash,
  }));
  let receipt: { logs: Array<{ topics: string[]; data: string }> } | null = null;
  const txHash = await send('Registering the agreement on-chain', async () => {
    const tx = await escrow.createProject(
      input.developer,
      input.reviewer,
      TOKEN_ADDRESS,
      parseUnits(String(input.budget), decimals),
      BigInt(input.reviewWindowDays * 86_400),
      featureInputs
    );
    return {
      hash: tx.hash,
      wait: async () => {
        receipt = await tx.wait();
      },
    };
  });
  const iface = new Interface(PROOFPAY_ESCROW_ABI);
  for (const log of (receipt as { logs: Array<{ topics: string[]; data: string }> } | null)?.logs ?? []) {
    try {
      const parsed = iface.parseLog(log);
      if (parsed?.name === 'ProjectCreated') {
        return { txHash, onChainProjectId: parsed.args.projectId.toString() };
      }
    } catch {
      // not our event
    }
  }
  throw new Error('Agreement transaction succeeded but no ProjectCreated event was found.');
}

export async function acceptProjectOnChain(wallet: string, onChainProjectId: string) {
  const escrow = await escrowFor(wallet);
  return send('Confirming the agreement on-chain', () => escrow.acceptProject(BigInt(onChainProjectId)));
}

/** Approves the exact budget if needed, then funds. Returns the fundProject tx hash. */
export async function fundProjectOnChain(wallet: string, onChainProjectId: string, budget: number) {
  const signer = await signerFor(wallet);
  const token = new Contract(TOKEN_ADDRESS, ERC20_ABI, signer);
  const amount = parseUnits(String(budget), Number(await token.decimals()));
  const balance: bigint = await token.balanceOf(wallet);
  if (balance < amount) {
    throw new Error('Not enough test tokens in this wallet. Use “Get test tokens” first.');
  }
  const allowance: bigint = await token.allowance(wallet, ESCROW_ADDRESS);
  if (allowance < amount) {
    await send('Approving test tokens', () => token.approve(ESCROW_ADDRESS, amount));
  }
  const escrow = new Contract(ESCROW_ADDRESS, PROOFPAY_ESCROW_ABI, signer);
  return send('Funding the escrow', () => escrow.fundProject(BigInt(onChainProjectId)));
}

export async function approveAndReleaseOnChain(wallet: string, onChainProjectId: string, featureIndex: number) {
  const escrow = await escrowFor(wallet);
  return send('Releasing payment', () => escrow.approveAndRelease(BigInt(onChainProjectId), BigInt(featureIndex)));
}

export async function releaseAfterWindowOnChain(wallet: string, onChainProjectId: string, featureIndex: number) {
  const escrow = await escrowFor(wallet);
  return send('Releasing payment', () => escrow.releaseAfterWindow(BigInt(onChainProjectId), BigInt(featureIndex)));
}

export async function reclaimOverdueOnChain(wallet: string, onChainProjectId: string, featureIndex: number) {
  const escrow = await escrowFor(wallet);
  return send('Reclaiming funds', () => escrow.reclaimOverdue(BigInt(onChainProjectId), BigInt(featureIndex)));
}

/** Mutual early cancel (FR-6.3): offer, withdraw and accept a split of the locked funds. */
export async function proposeMutualCancelOnChain(wallet: string, onChainProjectId: string, developerAmount: number) {
  const escrow = await escrowFor(wallet);
  const units = await toTokenUnits(developerAmount);
  return send('Offering the split', () => escrow.proposeMutualCancel(BigInt(onChainProjectId), units));
}

export async function withdrawMutualCancelOnChain(wallet: string, onChainProjectId: string) {
  const escrow = await escrowFor(wallet);
  return send('Withdrawing the offer', () => escrow.withdrawMutualCancel(BigInt(onChainProjectId)));
}

export async function acceptMutualCancelOnChain(wallet: string, onChainProjectId: string, developerAmount: number) {
  const escrow = await escrowFor(wallet);
  const units = await toTokenUnits(developerAmount);
  return send('Accepting the split', () => escrow.acceptMutualCancel(BigInt(onChainProjectId), units));
}

/**
 * checkIdHash matches the backend: keccak256 of the locked check name.
 * A client first approves the dispute fee the project was agreed with (FR-7.9).
 */
export async function openDisputeOnChain(
  wallet: string,
  onChainProjectId: string,
  featureIndex: number,
  checkName: string,
  clientFee?: { featurePrice: number }
) {
  const escrow = await escrowFor(wallet);
  if (clientFee) {
    const bps = BigInt(await escrow.projectDisputeFeeBps(BigInt(onChainProjectId)));
    const fee = ((await toTokenUnits(clientFee.featurePrice)) * bps) / 10_000n;
    if (fee > 0n) {
      const token = new Contract(TOKEN_ADDRESS, ERC20_ABI, await signerFor(wallet));
      if ((await token.balanceOf(wallet)) < fee) {
        throw new Error('Your wallet does not hold enough test tokens for the dispute fee.');
      }
      if ((await token.allowance(wallet, ESCROW_ADDRESS)) < fee) {
        await send('Approving the dispute fee', () => token.approve(ESCROW_ADDRESS, fee));
      }
    }
  }
  return send('Opening the dispute', () =>
    escrow.openDispute(BigInt(onChainProjectId), BigInt(featureIndex), keccakId(checkName))
  );
}

/** FR-6.4: deadlines are whole seconds on-chain. */
export async function requestDeadlineExtensionOnChain(
  wallet: string,
  onChainProjectId: string,
  featureIndex: number,
  newDeadlineSeconds: number
) {
  const escrow = await escrowFor(wallet);
  return send('Asking for more time', () =>
    escrow.requestDeadlineExtension(BigInt(onChainProjectId), BigInt(featureIndex), BigInt(newDeadlineSeconds))
  );
}

export async function respondDeadlineExtensionOnChain(
  wallet: string,
  onChainProjectId: string,
  featureIndex: number,
  newDeadlineSeconds: number,
  accept: boolean
) {
  const escrow = await escrowFor(wallet);
  return send(accept ? 'Accepting the new deadline' : 'Refusing the new deadline', () =>
    escrow.respondDeadlineExtension(BigInt(onChainProjectId), BigInt(featureIndex), BigInt(newDeadlineSeconds), accept)
  );
}

export async function resolveDisputeOnChain(
  wallet: string,
  onChainProjectId: string,
  featureIndex: number,
  payDeveloper: boolean
) {
  const escrow = await escrowFor(wallet);
  return send('Recording the decision', () =>
    escrow.resolveDispute(BigInt(onChainProjectId), BigInt(featureIndex), payDeveloper)
  );
}

export async function setReviewerApprovedOnChain(wallet: string, reviewer: string, approved: boolean) {
  const escrow = await escrowFor(wallet);
  return send('Updating the reviewer on-chain', () => escrow.setReviewerApproved(reviewer, approved));
}

export async function setPausedOnChain(wallet: string, paused: boolean) {
  const escrow = await escrowFor(wallet);
  return send(paused ? 'Pausing new projects' : 'Resuming new projects', () =>
    paused ? escrow.pauseNewProjects() : escrow.unpauseNewProjects()
  );
}

/** Testnet faucet: the demo token lets anyone mint valueless test tokens. */
export async function mintTestTokens(wallet: string, amount = 1000) {
  const signer = await signerFor(wallet);
  const token = new Contract(TOKEN_ADDRESS, ERC20_ABI, signer);
  const units = parseUnits(String(amount), Number(await token.decimals()));
  return send('Minting test tokens', () => token.mint(wallet, units));
}
