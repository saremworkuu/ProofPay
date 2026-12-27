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
