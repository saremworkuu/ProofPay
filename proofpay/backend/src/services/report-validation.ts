/**
 * Validates a test-runner report against the locked feature before the
 * attester signs it. The attester must never sign a result the runner
 * could not have produced from the agreed checks (FR-4.3, FR-4.5, FR-5.4).
 */

export interface LockedFeatureForReport {
  specHash: string;
  submittedCommit: string | null;
  checks: Array<{ name: string }>;
}

export type ReportCheck = {
  name: string;
  passed: boolean;
  durationMs: number;
  log?: string;
};

export type ReportValidation =
  | { ok: true; checks: ReportCheck[]; overallPassed: boolean }
  | { ok: false; error: string; code: string };

export function validateRunnerReport(
  feature: LockedFeatureForReport,
  body: { commitHash?: unknown; specHash?: unknown; checks?: unknown; overallPassed?: unknown }
): ReportValidation {
  if (!feature.submittedCommit) {
    return { ok: false, code: 'NO_SUBMISSION', error: 'Feature has no submitted commit to report on.' };
  }
  if (
    typeof body.commitHash !== 'string' ||
    body.commitHash.trim().toLowerCase() !== feature.submittedCommit.trim().toLowerCase()
  ) {
    return {
      ok: false,
      code: 'COMMIT_MISMATCH',
      error: 'Report commit does not match the commit the developer submitted.',
    };
  }
  if (typeof body.specHash !== 'string' || body.specHash.toLowerCase() !== feature.specHash.toLowerCase()) {
    return {
      ok: false,
      code: 'SPEC_MISMATCH',
      error: 'Report was produced from checks that do not match the locked agreement.',
    };
  }
  if (!Array.isArray(body.checks)) {
    return { ok: false, code: 'INVALID_CHECKS', error: 'Report must include a checks array.' };
  }

  const checks: ReportCheck[] = [];
  for (const raw of body.checks as unknown[]) {
    const c = (raw ?? {}) as Record<string, unknown>;
    if (typeof c.name !== 'string' || typeof c.passed !== 'boolean') {
      return { ok: false, code: 'INVALID_CHECKS', error: 'Each check needs a name and a boolean passed.' };
    }
    checks.push({
      name: c.name,
      passed: c.passed,
      durationMs: Number.isInteger(c.durationMs) && (c.durationMs as number) >= 0 ? (c.durationMs as number) : 0,
      log: typeof c.log === 'string' ? c.log.slice(0, 16 * 1024) : undefined,
    });
  }

  const locked = feature.checks.map((c) => c.name);
  const reported = checks.map((c) => c.name);
  const sameSet =
    locked.length === reported.length &&
    new Set(reported).size === reported.length &&
    locked.every((name) => reported.includes(name));
  if (!sameSet) {
    return {
      ok: false,
      code: 'CHECKS_MISMATCH',
      error: `Report must contain exactly the locked checks: ${locked.join(', ')}.`,
    };
  }

  // Pass/fail is derived here, never trusted from the runner's summary flag.
  const overallPassed = checks.every((c) => c.passed);
  if (body.overallPassed !== undefined && Boolean(body.overallPassed) !== overallPassed) {
    return {
      ok: false,
      code: 'INCONSISTENT_RESULT',
      error: 'overallPassed does not agree with the individual check results.',
    };
  }

  return { ok: true, checks, overallPassed };
}
