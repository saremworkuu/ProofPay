import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ethers } from 'ethers';
import {
  EIP712_DOMAIN_NAME,
  EIP712_DOMAIN_VERSION,
  TEST_RESULT_TYPES,
  signTestResultAttestation,
} from '../services/attester';
import {
  isValidCommitHash,
  isValidRepoUrl,
  verifyRunnerSecret,
  verifyWebhookSignature,
} from '../services/github';
import crypto from 'crypto';

describe('ProofPay backend security & signing helpers', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('signs EIP-712 TestResult attestations matching ProofPayEscrow.sol domain and types', async () => {
    const ephemeral = ethers.Wallet.createRandom();
    process.env.ATTESTER_PRIVATE_KEY = ephemeral.privateKey;
    process.env.CHAIN_ID = '11155111';
    process.env.ESCROW_CONTRACT_ADDRESS = '0x1111111111111111111111111111111111111111';

    const input = {
      onChainProjectId: 7n,
      onChainFeatureIndex: 1n,
      commitHash: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0',
      reportHash: ethers.id('stored report'),
      passed: true,
      nonce: 42n,
      sigDeadline: BigInt(Math.floor(Date.now() / 1000) + 3600),
    };

    const result = await signTestResultAttestation(input);
    expect(result.signerAddress).toBe(ephemeral.address);

    const recovered = ethers.verifyTypedData(
      {
        name: EIP712_DOMAIN_NAME,
        version: EIP712_DOMAIN_VERSION,
        chainId: 11155111n,
        verifyingContract: process.env.ESCROW_CONTRACT_ADDRESS,
      },
      TEST_RESULT_TYPES,
      {
        projectId: input.onChainProjectId,
        featureId: input.onChainFeatureIndex,
        commitHash: result.commitBytes32,
        reportHash: input.reportHash,
        passed: input.passed,
        nonce: input.nonce,
        deadline: input.sigDeadline,
      },
      result.signature
    );

    expect(recovered).toBe(ephemeral.address);
    expect(JSON.stringify(result)).not.toContain(ephemeral.privateKey);
  });

  it('fails closed when ATTESTER_PRIVATE_KEY is missing', async () => {
    delete process.env.ATTESTER_PRIVATE_KEY;
    process.env.ESCROW_CONTRACT_ADDRESS = '0x1111111111111111111111111111111111111111';

    await expect(
      signTestResultAttestation({
        onChainProjectId: 1n,
        onChainFeatureIndex: 0n,
        commitHash: 'abcdef1',
        reportHash: ethers.id('stored report'),
        passed: false,
        nonce: 1n,
        sigDeadline: BigInt(Math.floor(Date.now() / 1000) + 600),
      })
    ).rejects.toThrow(/ATTESTER_PRIVATE_KEY/);
  });

  it('validates runner secrets and GitHub HMAC webhook signatures safely', () => {
    process.env.TEST_RUNNER_SECRET = 'unit-test-runner-secret-value';
    expect(verifyRunnerSecret('unit-test-runner-secret-value')).toBe(true);
    expect(verifyRunnerSecret('wrong-secret')).toBe(false);
    expect(verifyRunnerSecret(undefined)).toBe(false);

    const payload = JSON.stringify({ event: 'completed' });
    const secret = 'webhook-secret';
    const validSig =
      'sha256=' + crypto.createHmac('sha256', secret).update(payload).digest('hex');

    expect(verifyWebhookSignature(payload, validSig, secret)).toBe(true);
    expect(verifyWebhookSignature(payload, 'sha256=deadbeef', secret)).toBe(false);
    expect(verifyWebhookSignature(payload, validSig, undefined)).toBe(false);
  });

  it('validates repository URLs and commit hashes', () => {
    expect(isValidRepoUrl('https://github.com/northwind/online-shop')).toBe(true);
    expect(isValidRepoUrl('javascript:alert(1)')).toBe(false);
    expect(isValidRepoUrl('not-a-url')).toBe(false);

    expect(isValidCommitHash('a1b2c3d')).toBe(true);
    expect(isValidCommitHash('a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0')).toBe(true);
    expect(isValidCommitHash('123')).toBe(false);
    expect(isValidCommitHash('zzzzzzz')).toBe(false);
  });
});
