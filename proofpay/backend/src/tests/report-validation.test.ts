import { describe, it, expect } from 'vitest';
import { validateRunnerReport } from '../services/report-validation';

const feature = {
  specHash: '0xabc',
  submittedCommit: 'a1b2c3d',
  checks: [{ name: 'Register works' }, { name: 'Login works' }],
};
const ok = (name: string, passed = true) => ({ name, passed, durationMs: 5 });
const body = (overrides: Record<string, unknown> = {}) => ({
  commitHash: 'a1b2c3d',
  specHash: '0xabc',
  checks: [ok('Register works'), ok('Login works')],
  overallPassed: true,
  ...overrides,
});

describe('validateRunnerReport', () => {
  it('accepts a complete passing report and derives the result itself', () => {
    const r = validateRunnerReport(feature, body({ overallPassed: undefined }));
    expect(r).toMatchObject({ ok: true, overallPassed: true });
  });

  it('marks the report failed when any check failed', () => {
    const r = validateRunnerReport(
      feature,
      body({ checks: [ok('Register works'), ok('Login works', false)], overallPassed: false })
    );
    expect(r).toMatchObject({ ok: true, overallPassed: false });
  });

  it('rejects a pass flag that contradicts the checks', () => {
    const r = validateRunnerReport(feature, body({ checks: [ok('Register works'), ok('Login works', false)] }));
    expect(r).toMatchObject({ ok: false, code: 'INCONSISTENT_RESULT' });
  });

  it('rejects a report that leaves out, duplicates or adds checks', () => {
    expect(validateRunnerReport(feature, body({ checks: [ok('Register works')] }))).toMatchObject({ code: 'CHECKS_MISMATCH' });
    expect(
      validateRunnerReport(feature, body({ checks: [ok('Register works'), ok('Register works')] }))
    ).toMatchObject({ code: 'CHECKS_MISMATCH' });
    expect(
      validateRunnerReport(feature, body({ checks: [ok('Register works'), ok('Login works'), ok('Extra')] }))
    ).toMatchObject({ code: 'CHECKS_MISMATCH' });
  });

  it('rejects a different commit or spec hash (AT-9)', () => {
    expect(validateRunnerReport(feature, body({ commitHash: 'ffffff1' }))).toMatchObject({ code: 'COMMIT_MISMATCH' });
    expect(validateRunnerReport(feature, body({ specHash: '0xdef' }))).toMatchObject({ code: 'SPEC_MISMATCH' });
  });

  it('rejects a report when nothing was submitted', () => {
    expect(validateRunnerReport({ ...feature, submittedCommit: null }, body())).toMatchObject({ code: 'NO_SUBMISSION' });
  });
});

describe('report hashing (SRS 5.6 rule 4)', () => {
  it('matches the runner: canonical JSON, keys sorted, reportHash itself left out', async () => {
    const { hashReport, canonicalJson } = await import('../services/storage');
    const { ethers } = await import('ethers');
    const a = { projectId: 'p', featureId: 'f', checks: [{ name: 'x', passed: true, log: 'ok' }], overallPassed: true };
    const b = { overallPassed: true, checks: [{ log: 'ok', passed: true, name: 'x' }], featureId: 'f', projectId: 'p' };
    expect(hashReport(a)).toBe(hashReport(b));
    expect(hashReport({ ...a, reportHash: '0xabc' })).toBe(hashReport(a));
    expect(hashReport(a)).toBe(ethers.id(canonicalJson(a)));
    expect(hashReport({ ...a, overallPassed: false })).not.toBe(hashReport(a));
  });
});
