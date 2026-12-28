import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ethers } from 'ethers';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import {
  EIP712_DOMAIN_NAME,
  EIP712_DOMAIN_VERSION,
  TEST_RESULT_TYPES,
  signTestResultAttestation,
} from '../services/attester';
import {
  buildGitHubAuthorizeUrl,
  extractRunnerSecret,
  getGitHubOAuthConfig,
  isValidCommitHash,
  isValidRepoUrl,
  verifyRunnerSecret,
  verifyWebhookSignature,
} from '../services/github';
import { signOAuthState, verifyOAuthState } from '../middleware/auth';
import { saveReportArtifact } from '../services/storage';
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

    expect(extractRunnerSecret({ 'x-runner-secret': 'sec-1' })).toBe('sec-1');
    expect(extractRunnerSecret({ 'x-dispatch-token': 'sec-2' })).toBe('sec-2');
    expect(extractRunnerSecret({ authorization: 'Bearer sec-3' })).toBe('sec-3');
    expect(extractRunnerSecret({})).toBeUndefined();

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

  it('builds GitHub OAuth URLs and verifies signed OAuth state (FR-1.5)', () => {
    // The state is signed with JWT_SECRET; set one so the test does not depend on
    // the machine (with NODE_ENV=production and no secret, signing refuses to run).
    process.env.JWT_SECRET = 'test-jwt-secret-for-oauth-state';
    delete process.env.GITHUB_CLIENT_ID;
    delete process.env.GITHUB_CLIENT_SECRET;
    expect(getGitHubOAuthConfig()).toBeNull();

    process.env.GITHUB_CLIENT_ID = 'gh-client-123';
    process.env.GITHUB_CLIENT_SECRET = 'gh-secret-456';
    const cfg = getGitHubOAuthConfig();
    expect(cfg).toEqual({ clientId: 'gh-client-123', clientSecret: 'gh-secret-456' });

    const state = signOAuthState('user-1', 'nonce-abc');
    expect(verifyOAuthState(state)).toEqual({ userId: 'user-1' });
    expect(verifyOAuthState('not-a-valid-token')).toBeNull();

    const url = buildGitHubAuthorizeUrl({
      clientId: cfg!.clientId,
      state,
      redirectUri: 'http://localhost:3000/profile',
    });
    expect(url).toContain('https://github.com/login/oauth/authorize?');
    expect(url).toContain('client_id=gh-client-123');
    expect(url).toContain('scope=read%3Auser');
  });

  it('uploads report artifacts to Pinata when PINATA_JWT is set and falls back to disk otherwise', async () => {
    const prevJwt = process.env.PINATA_JWT;
    const prevDir = process.env.REPORT_STORAGE_DIR;
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'proofpay-storage-'));

    try {
      delete process.env.PINATA_JWT;
      process.env.REPORT_STORAGE_DIR = tmpDir;

      const diskRef = await saveReportArtifact('rep-1', { overallPassed: true });
      expect(diskRef).toBe('reports/rep-1.json');
      const written = JSON.parse(
        await fs.readFile(path.join(tmpDir, 'reports', 'rep-1.json'), 'utf8')
      );
      expect(written).toEqual({ overallPassed: true });

      process.env.PINATA_JWT = 'test-pinata-jwt';
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ IpfsHash: 'QmTestCid123' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      );

      const ipfsRef = await saveReportArtifact('rep-2', { overallPassed: false });
      expect(ipfsRef).toBe('ipfs://QmTestCid123');
      expect(fetchSpy).toHaveBeenCalledWith(
        'https://api.pinata.cloud/pinning/pinJSONToIPFS',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer test-pinata-jwt',
          }),
        })
      );
      fetchSpy.mockRestore();
    } finally {
      if (prevJwt === undefined) delete process.env.PINATA_JWT;
      else process.env.PINATA_JWT = prevJwt;
      if (prevDir === undefined) delete process.env.REPORT_STORAGE_DIR;
      else process.env.REPORT_STORAGE_DIR = prevDir;
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
