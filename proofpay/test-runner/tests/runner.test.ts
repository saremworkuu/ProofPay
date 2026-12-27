import { describe, it, expect } from 'vitest';
import { ethers } from 'ethers';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { LockedSpec, canonicalJson, computeFeatureSpecHash } from '../scripts/lib';
import { VerificationError, verifySpec } from '../scripts/verify-tests';
import { buildReport } from '../scripts/build-report';
import { assertReportIntact, deriveNonce } from '../scripts/send-result';
import { runChecks, tail } from '../scripts/run-checks';

const checks = [
  { name: 'Register works', description: 'New user can sign up', command: 'npm test -- register' },
  { name: 'Login works', description: 'Valid credentials log in', command: 'npm test -- login' },
];

function makeSpec(overrides: Partial<LockedSpec> = {}): LockedSpec {
  const base = {
    projectId: 'proj1',
    featureId: 'feat1',
    title: 'User sign-up and login',
    description: 'Email and password auth',
    checks,
    repoUrl: 'https://github.com/dev/shop',
    commitHash: 'a1b2c3d',
  };
  return { ...base, specHash: computeFeatureSpecHash(base), ...overrides };
}

describe('spec fingerprint', () => {
  it('matches the backend algorithm (keccak256 of JSON.stringify({title, description, checks}))', () => {
    // Same expression as backend/src/services/chain.ts computeFeatureSpecHash.
    const backend = ethers.id(
      JSON.stringify({ title: 'User sign-up and login', description: 'Email and password auth', checks })
    );
    expect(computeFeatureSpecHash(makeSpec())).toBe(backend);
  });

  it('accepts an unchanged spec', () => {
    expect(() => verifySpec(makeSpec(), { commitHash: 'A1B2C3D' })).not.toThrow();
  });

  it('rejects a spec whose test command changed after agreement (AT-9)', () => {
    const original = makeSpec();
    const tampered = {
      ...original,
      checks: [{ ...checks[0], command: 'true' }, checks[1]],
    };
    expect(() => verifySpec(tampered, {})).toThrow(VerificationError);
  });

  it('rejects a dispatch for a different commit or repo', () => {
    expect(() => verifySpec(makeSpec(), { commitHash: 'deadbeef' })).toThrow(/does not match/);
    expect(() => verifySpec(makeSpec(), { repoUrl: 'https://github.com/evil/shop' })).toThrow(/does not match/);
    expect(() => verifySpec(makeSpec(), { repoUrl: 'https://github.com/Dev/shop.git' })).not.toThrow();
  });
});

describe('report', () => {
  const resolved = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0';
  const pass = (name: string) => ({ name, passed: true, durationMs: 10, exitCode: 0, timedOut: false, log: 'ok' });

  it('passes only when every locked check passed', () => {
    const r = buildReport({ spec: makeSpec(), results: checks.map((c) => pass(c.name)), resolvedCommit: resolved, image: 'node' });
    expect(r.overallPassed).toBe(true);
    expect(r.totalDurationMs).toBe(20);
  });

  it('treats a missing check result as a failure', () => {
    const r = buildReport({ spec: makeSpec(), results: [pass('Register works')], resolvedCommit: resolved, image: 'node' });
    expect(r.overallPassed).toBe(false);
    expect(r.checks.map((c) => c.name)).toEqual(['Register works', 'Login works']);
  });

  it('ignores results for checks that were never agreed', () => {
    const r = buildReport({
      spec: makeSpec(),
      results: [...checks.map((c) => pass(c.name)), pass('Extra')],
      resolvedCommit: resolved,
      image: 'node',
    });
    expect(r.checks).toHaveLength(2);
  });

  it('has a deterministic hash and detects tampering', () => {
    const input = { spec: makeSpec(), results: checks.map((c) => pass(c.name)), resolvedCommit: resolved, image: 'node' };
    const a = buildReport(input);
    expect(buildReport(input).reportHash).toBe(a.reportHash);
    expect(() => assertReportIntact(a)).not.toThrow();
    expect(() => assertReportIntact({ ...a, overallPassed: false })).toThrow(/hash mismatch/);
  });

  it('canonical JSON sorts keys', () => {
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: 3 }] })).toBe('{"a":[{"c":3,"d":2}],"b":1}');
  });
});

describe('nonce', () => {
  it('is stable per run attempt and differs between attempts', () => {
    expect(deriveNonce('123', '1')).toBe(123001n);
    expect(deriveNonce('123', '1')).toBe(deriveNonce('123', '1'));
    expect(deriveNonce('123', '2')).not.toBe(deriveNonce('123', '1'));
  });
});

describe('runChecks (no sandbox)', () => {
  it('records pass, fail, empty command and timeout', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proofpay-'));
    const node = JSON.stringify(process.execPath);
    const { results } = await runChecks(
      {
        checks: [
          { name: 'ok', description: '', command: `${node} -e "console.log('hi')"` },
          { name: 'bad', description: '', command: `${node} -e "process.exit(3)"` },
          { name: 'none', description: '', command: '' },
          { name: 'slow', description: '', command: `${node} -e "setTimeout(()=>{},10000)"` },
        ],
      },
      { targetDir: dir, image: 'unused', sandbox: 'none', timeoutMs: 1500 },
      null
    );
    expect(results.map((r) => [r.name, r.passed])).toEqual([
      ['ok', true],
      ['bad', false],
      ['none', false],
      ['slow', false],
    ]);
    expect(results[0].log).toContain('hi');
    expect(results[1].exitCode).toBe(3);
    expect(results[3].timedOut).toBe(true);
  }, 20000);

  it('truncates long logs to the tail', () => {
    const out = tail('x'.repeat(20000) + 'END', 100);
    expect(out.endsWith('END')).toBe(true);
    expect(out.length).toBeLessThan(200);
  });
});
