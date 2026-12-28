/**
 * Step 4 of the ProofPay runner (FR-4.5, NFR-5).
 *
 * Re-checks the report hash, then posts the report to the backend, which
 * validates it against the locked checks and signs the EIP-712 TestResult
 * attestation the escrow contract accepts.
 *
 * The nonce is derived from the GitHub run id and attempt, so re-sending the
 * same run can never be recorded twice; a re-run attempt gets a fresh nonce.
 *
 * Usage:
 *   PROOFPAY_API_URL=... TEST_RUNNER_SECRET=... \
 *   tsx scripts/send-result.ts [--report report.json]
 */
import { TestReport, apiBase, hashReport, isMain, parseArgs, readJson, requireEnv } from './lib';

export function deriveNonce(runId: string | undefined, runAttempt: string | undefined): bigint {
  if (runId && /^\d+$/.test(runId)) {
    const attempt = runAttempt && /^\d+$/.test(runAttempt) ? BigInt(runAttempt) : 1n;
    return BigInt(runId) * 1000n + attempt;
  }
  return BigInt(Date.now());
}

export function assertReportIntact(report: TestReport): void {
  const { reportHash, ...body } = report;
  const recomputed = hashReport(body);
  if (recomputed !== reportHash) {
    throw new Error(`Report hash mismatch (file says ${reportHash}, content hashes to ${recomputed}).`);
  }
}

export function toBackendPayload(report: TestReport, nonce: bigint) {
  return {
    // The whole report: the backend re-hashes it, stores it, and the attester signs
    // that hash, which the contract records (SRS 3, SRS 5.6 rule 4).
    report,
    repoUrl: report.repoUrl,
    commitHash: report.commitHash,
    resolvedCommit: report.resolvedCommit,
    specHash: report.specHash,
    reportHash: report.reportHash,
    overallPassed: report.overallPassed,
    totalDurationMs: report.totalDurationMs,
    checks: report.checks,
    runner: report.runner,
    nonce: nonce.toString(),
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const report = readJson<TestReport>(args.report ?? 'report.json');
  assertReportIntact(report);

  const nonce = deriveNonce(report.runner.runId, report.runner.runAttempt);
  const url = `${apiBase()}/api/projects/${encodeURIComponent(report.projectId)}/features/${encodeURIComponent(report.featureId)}/report`;

  let lastError = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-runner-secret': requireEnv('TEST_RUNNER_SECRET'),
      },
      body: JSON.stringify(toBackendPayload(report, nonce)),
    }).catch((err: Error) => ({ ok: false, status: 0, json: async () => ({ error: err.message }) }));

    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      attestation?: { signature: string; signerAddress: string };
    };
    if (res.ok) {
      console.log(
        `Report accepted: ${report.overallPassed ? 'PASSED' : 'FAILED'}; attested by ${body.attestation?.signerAddress ?? 'unknown'}.`
      );
      return;
    }
    lastError = `${res.status}: ${body.error ?? 'unknown error'}`;
    // 4xx is a definite answer (bad secret, wrong state, duplicate); only retry network/5xx.
    if (res.status >= 400 && res.status < 500) break;
    await new Promise((r) => setTimeout(r, attempt * 2000));
  }
  throw new Error(`Backend rejected the report (${lastError}).`);
}

if (isMain(import.meta.url)) {
  main().catch((err) => {
    console.error(`::error::${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
