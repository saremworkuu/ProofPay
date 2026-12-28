/**
 * Backend <-> ProofPayEscrow integration test against a real local chain.
 *
 * Runs only when CHAIN_IT_RPC is set, e.g.:
 *   (cd ../contracts && npx hardhat compile && npx hardhat node)   # terminal 1
 *   CHAIN_IT_RPC=http://127.0.0.1:8545 npm test                    # terminal 2
 *
 * Deploys the compiled contract, then drives it with the backend's own
 * attester signer and relayer, proving the contract accepts what the backend
 * signs (domain, types and commit encoding all match).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { ethers } from 'ethers';
import fs from 'fs';
import path from 'path';
import { signTestResultAttestation } from '../services/attester';
import {
  assertChainFeatureState,
  assertEscrowTxSucceeded,
  compareAgreement,
  isChainEnabled,
  readChainFeature,
  readChainProject,
  relayTestResult,
} from '../services/chain';

const RPC = process.env.CHAIN_IT_RPC;

// Hardhat's well-known local dev accounts (no value anywhere).
const KEYS = {
  owner: '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
  attester: '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
  client: '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a',
  developer: '0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6',
  reviewer: '0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a',
};

function artifact(name: string): { abi: ethers.InterfaceAbi; bytecode: string } {
  const file = path.resolve(__dirname, `../../../contracts/artifacts/contracts/${name}.sol/${name}.json`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

describe.skipIf(!RPC)('backend <-> escrow contract (local chain)', () => {
  let provider: ethers.JsonRpcProvider;
  let escrow: ethers.Contract;
  let token: ethers.Contract;
  let projectId: bigint;
  let fundTxHash: string;
  const specHashes = [ethers.id('spec-login'), ethers.id('spec-checkout')];
  const w = {} as Record<keyof typeof KEYS, ethers.Wallet>;

  beforeAll(async () => {
    provider = new ethers.JsonRpcProvider(RPC, undefined, { cacheTimeout: -1 });
    const chainId = (await provider.getNetwork()).chainId;
    for (const [k, key] of Object.entries(KEYS)) {
      w[k as keyof typeof KEYS] = new ethers.Wallet(key, provider);
    }
    // NonceManager avoids nonce races between back-to-back deploys.
    const owner = new ethers.NonceManager(w.owner);

    const T = artifact('MockERC20');
    token = (await (await new ethers.ContractFactory(T.abi, T.bytecode, owner).deploy('Test USDC', 'tUSDC', 6)).waitForDeployment()) as ethers.Contract;
    const E = artifact('ProofPayEscrow');
    escrow = (await (await new ethers.ContractFactory(E.abi, E.bytecode, owner).deploy(w.owner.address, w.attester.address)).waitForDeployment()) as ethers.Contract;
    const escrowAddr = await escrow.getAddress();

    await (await (escrow.connect(owner) as ethers.Contract).setReviewerApproved(w.reviewer.address, true)).wait();
    const budget = ethers.parseUnits('300', 6);
    await (await (token.connect(owner) as ethers.Contract).mint(w.client.address, budget)).wait();
    await (await (token.connect(w.client) as ethers.Contract).approve(escrowAddr, budget)).wait();

    const now = (await provider.getBlock('latest'))!.timestamp;
    const asClient = escrow.connect(w.client) as ethers.Contract;
    await (
      await asClient.createProject(w.developer.address, w.reviewer.address, await token.getAddress(), budget, 0, [
        { price: ethers.parseUnits('80', 6), deadline: now + 10 * 86400, specHash: specHashes[0] },
        { price: ethers.parseUnits('220', 6), deadline: now + 10 * 86400, specHash: specHashes[1] },
      ])
    ).wait();
    projectId = (await escrow.nextProjectId()) - 1n;
    await (await (escrow.connect(w.developer) as ethers.Contract).acceptProject(projectId)).wait();
    const fundTx = await asClient.fundProject(projectId);
    await fundTx.wait();

    process.env.RPC_URL = RPC;
    process.env.CHAIN_ID = chainId.toString();
    process.env.ESCROW_CONTRACT_ADDRESS = escrowAddr;
    process.env.ATTESTER_PRIVATE_KEY = KEYS.attester;
    process.env.RELAYER_PRIVATE_KEY = KEYS.owner;
    fundTxHash = fundTx.hash;
  }, 60_000);

  it('verifies the funding transaction and that the chain agreement matches the database', async () => {
    expect(isChainEnabled()).toBe(true);
    await assertEscrowTxSucceeded(fundTxHash);
    const chainProject = await readChainProject(projectId);
    expect(chainProject.state).toBe('Funded');
    const chainSpecs = [
      (await readChainFeature(projectId, 0)).specHash,
      (await readChainFeature(projectId, 1)).specHash,
    ];
    const db = {
      clientWallet: w.client.address.toLowerCase(),
      developerWallet: w.developer.address.toLowerCase(),
      reviewerWallet: w.reviewer.address.toLowerCase(),
      featureSpecHashes: specHashes,
    };
    expect(compareAgreement(chainProject, chainSpecs, db)).toBeNull();
    expect(compareAgreement(chainProject, chainSpecs, { ...db, featureSpecHashes: [specHashes[1], specHashes[0]] })).toMatch(
      /spec hash/
    );
  });

  it('relays a failing then a passing backend attestation, and never double-records', async () => {
    const deadline = BigInt((await provider.getBlock('latest'))!.timestamp + 3600);
    const sign = (passed: boolean, nonce: bigint) =>
      signTestResultAttestation({
        onChainProjectId: projectId,
        onChainFeatureIndex: 1n,
        commitHash: 'a1b2c3d',
        reportHash: ethers.id(`report-${nonce}`),
        passed,
        nonce,
        sigDeadline: deadline,
      });

    const fail = await sign(false, 555001n);
    const r1 = await relayTestResult({ onChainProjectId: projectId, featureIndex: 1n, commitBytes32: fail.commitBytes32, reportHash: ethers.id(`report-${555001n}`), passed: false, nonce: 555001n, sigDeadline: deadline, signature: fail.signature });
    expect(r1.txHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect((await readChainFeature(projectId, 1)).state).toBe('SubmittedFailed');

    // Same nonce again (e.g. runner retry after a lost response): no second tx.
    const again = await relayTestResult({ onChainProjectId: projectId, featureIndex: 1n, commitBytes32: fail.commitBytes32, reportHash: ethers.id(`report-${555001n}`), passed: false, nonce: 555001n, sigDeadline: deadline, signature: fail.signature });
    expect(again).toEqual({ txHash: null, alreadyRecorded: true });

    const pass = await sign(true, 556001n);
    await relayTestResult({ onChainProjectId: projectId, featureIndex: 1n, commitBytes32: pass.commitBytes32, reportHash: ethers.id(`report-${556001n}`), passed: true, nonce: 556001n, sigDeadline: deadline, signature: pass.signature });
    const f = await readChainFeature(projectId, 1);
    expect(f.state).toBe('Passed');
    expect(f.latestCommitHash).toBe(ethers.id('a1b2c3d'));
  });

  it('mirrors a client approval only after the chain shows Paid', async () => {
    await expect(assertChainFeatureState(projectId.toString(), 1, ['Paid'])).rejects.toThrow(/Passed/);
    const tx = await (escrow.connect(w.client) as ethers.Contract).approveAndRelease(projectId, 1n);
    await tx.wait();
    await assertEscrowTxSucceeded(tx.hash);
    await expect(assertChainFeatureState(projectId.toString(), 1, ['Paid'])).resolves.toBeUndefined();
    expect(await token.balanceOf(w.developer.address)).toBe(ethers.parseUnits('220', 6));
  });

  it('rejects a transaction hash that did not go to the escrow contract', async () => {
    const tx = await w.owner.sendTransaction({ to: w.client.address, value: 1n });
    await tx.wait();
    await expect(assertEscrowTxSucceeded(tx.hash)).rejects.toThrow(/not sent to the ProofPay escrow/);
  });
});
