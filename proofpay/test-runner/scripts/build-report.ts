/**
 * Step 3 of the ProofPay runner (FR-4.4, FR-4.7).
 *
 * Combines the locked spec and the raw check results into the report both
 * client and developer see, and computes a deterministic report hash
 * (keccak256 of canonical JSON) so the same report can be verified later.
 *
 * Every locked check must have exactly one result, in locked order. A check
 * that is missing from the results counts as failed: a report can never
 * pass by leaving a check out.
 *
 * Usage:
 *   tsx scripts/build-report.ts --spec locked-spec.json --results results.json \
 *       --resolved-commit <full sha> [--out report.json]
 */
import {
  CheckResult,
  LockedSpec,
  TestReport,
  hashReport,
  isMain,
  parseArgs,
  readJson,
  writeJson,
} from './lib';

export function buildReport(input: {
  spec: LockedSpec;
  results: CheckResult[];
  resolvedCommit: string;
  image: string;
  runId?: string;
  runAttempt?: string;
}): TestReport {
  const byName = new Map(input.results.map((r) => [r.name, r]));
  const checks: CheckResult[] = input.spec.checks.map(
    (locked) =>
      byName.get(locked.name) ?? {
        name: locked.name,
        passed: false,
        durationMs: 0,
        exitCode: null,
        timedOut: false,
        log: 'No result was produced for this check.',
      }
  );

  const body: Omit<TestReport, 'reportHash'> = {
    projectId: input.spec.projectId,
    featureId: input.spec.featureId,
    repoUrl: input.spec.repoUrl,
    commitHash: input.spec.commitHash,
    resolvedCommit: input.resolvedCommit,
    specHash: input.spec.specHash,
    overallPassed: checks.length > 0 && checks.every((c) => c.passed),
    totalDurationMs: checks.reduce((sum, c) => sum + c.durationMs, 0),
    checks,
    runner: {
      runId: input.runId ?? 'local',
      runAttempt: input.runAttempt ?? '1',
      image: input.image,
    },
  };
  return { ...body, reportHash: hashReport(body) };
}

export function formatSummary(report: TestReport): string {
  const lines = [
    `## ProofPay test report: ${report.overallPassed ? 'PASSED' : 'FAILED'}`,
    '',
    `Commit \`${report.resolvedCommit}\` · ${report.totalDurationMs} ms · report hash \`${report.reportHash}\``,
    '',
    '| Check | Result | Time |',
    '| --- | --- | --- |',
    ...report.checks.map(
      (c) =>
        `| ${c.name.replace(/\|/g, '\\|')} | ${c.passed ? 'Passed' : c.timedOut ? 'Timed out' : 'Failed'} | ${c.durationMs} ms |`
    ),
  ];
  return lines.join('\n') + '\n';
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const spec = readJson<LockedSpec>(args.spec ?? 'locked-spec.json');
  const raw = readJson<{ image: string; results: CheckResult[] }>(args.results ?? 'results.json');
  const resolvedCommit = args['resolved-commit'];
  if (!resolvedCommit || !/^[0-9a-f]{40}$/i.test(resolvedCommit)) {
    throw new Error('--resolved-commit must be the full 40-character SHA that was checked out.');
  }

  const report = buildReport({
    spec,
    results: raw.results,
    resolvedCommit,
    image: raw.image,
    runId: process.env.GITHUB_RUN_ID,
    runAttempt: process.env.GITHUB_RUN_ATTEMPT,
  });
  writeJson(args.out ?? 'report.json', report);

  const summary = formatSummary(report);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const fs = await import('fs');
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  }
  console.log(summary);
}

if (isMain(import.meta.url)) {
  main().catch((err) => {
    console.error(`::error::${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
