/**
 * Step 1 of the ProofPay runner (FR-4.3, AT-9).
 *
 * Fetches the feature's locked spec from the backend, recomputes the spec
 * fingerprint from the checks it received, and refuses to continue unless it
 * matches the hash stored at agreement time. Also checks that the repo and
 * commit we were dispatched with are the ones the developer actually submitted.
 *
 * Usage:
 *   PROOFPAY_API_URL=... TEST_RUNNER_SECRET=... \
 *   tsx scripts/verify-tests.ts --project <id> --feature <id> \
 *       [--repo <url>] [--commit <sha>] [--out locked-spec.json]
 */
import {
  LockedSpec,
  apiBase,
  computeFeatureSpecHash,
  isMain,
  parseArgs,
  requireEnv,
  writeJson,
} from './lib';

export class VerificationError extends Error {}

export function verifySpec(
  spec: LockedSpec,
  expected: { repoUrl?: string; commitHash?: string }
): void {
  if (!Array.isArray(spec.checks) || spec.checks.length === 0) {
    throw new VerificationError('Locked spec has no checks; nothing to run.');
  }

  const recomputed = computeFeatureSpecHash(spec);
  if (recomputed.toLowerCase() !== spec.specHash.toLowerCase()) {
    throw new VerificationError(
      `Spec fingerprint mismatch: agreement stored ${spec.specHash}, runner computed ${recomputed}. ` +
        'The checks changed after the agreement was locked; refusing to run.'
    );
  }

  const missingCommand = spec.checks.filter((c) => !c.command.trim()).map((c) => c.name);
  if (missingCommand.length > 0) {
    // Not fatal: those checks are reported as failed so the report stays complete.
    console.warn(`Checks with no linked command will fail: ${missingCommand.join(', ')}`);
  }

  if (!spec.commitHash) {
    throw new VerificationError('Feature has no submitted commit.');
  }
  if (expected.commitHash && expected.commitHash.toLowerCase() !== spec.commitHash.toLowerCase()) {
    throw new VerificationError(
      `Dispatched commit ${expected.commitHash} does not match submitted commit ${spec.commitHash}.`
    );
  }
  if (expected.repoUrl && normalizeRepo(expected.repoUrl) !== normalizeRepo(spec.repoUrl)) {
    throw new VerificationError(
      `Dispatched repo ${expected.repoUrl} does not match submitted repo ${spec.repoUrl}.`
    );
  }
}

export function normalizeRepo(url: string): string {
  return url.trim().toLowerCase().replace(/\.git$/, '').replace(/\/+$/, '');
}

export async function fetchLockedSpec(projectId: string, featureId: string): Promise<LockedSpec> {
  const url = `${apiBase()}/api/projects/${encodeURIComponent(projectId)}/features/${encodeURIComponent(featureId)}/spec`;
  const res = await fetch(url, {
    headers: { 'x-runner-secret': requireEnv('TEST_RUNNER_SECRET') },
  });
  const body = (await res.json().catch(() => ({}))) as { spec?: LockedSpec; error?: string };
  if (!res.ok || !body.spec) {
    throw new Error(`Backend refused spec request (${res.status}): ${body.error ?? 'no spec returned'}`);
  }
  return body.spec;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const projectId = args.project ?? requireEnv('PROJECT_ID');
  const featureId = args.feature ?? requireEnv('FEATURE_ID');
  const out = args.out ?? 'locked-spec.json';

  const spec = await fetchLockedSpec(projectId, featureId);
  verifySpec(spec, { repoUrl: args.repo, commitHash: args.commit });
  writeJson(out, spec);
  console.log(
    `Verified ${spec.checks.length} locked check(s) for feature ${featureId}; spec hash ${spec.specHash}.`
  );
}

if (isMain(import.meta.url)) {
  main().catch((err) => {
    console.error(`::error::${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
