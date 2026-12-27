import crypto from 'crypto';

export function isValidRepoUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isValidCommitHash(hash: string): boolean {
  return /^[0-9a-fA-F]{7,40}$/.test(hash.trim());
}

export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  secret: string | undefined
): boolean {
  if (!secret || !signatureHeader) return false;
  const expected =
    'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(signatureHeader);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function verifyRunnerSecret(provided: string | undefined): boolean {
  const expected = process.env.TEST_RUNNER_SECRET;
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface TestRunDispatch {
  dispatched: boolean;
  reason?: string;
}

/**
 * Starts the ProofPay runner workflow (test-runner/.github/workflows/run-tests.yml)
 * in the runner repository via workflow_dispatch. Configure:
 *   GITHUB_RUNNER_REPO      owner/name of the runner repository
 *   GITHUB_DISPATCH_TOKEN   token with actions:write on that repository only
 *   GITHUB_RUNNER_REF       branch to run (default main)
 * Never throws: a failed dispatch must not lose the developer's submission.
 */
export async function dispatchTestRun(input: {
  projectId: string;
  featureId: string;
  repoUrl: string;
  commitHash: string;
}): Promise<TestRunDispatch> {
  const repo = process.env.GITHUB_RUNNER_REPO?.trim();
  const token = process.env.GITHUB_DISPATCH_TOKEN?.trim();
  if (!repo || !token) {
    return { dispatched: false, reason: 'Test runner dispatch is not configured.' };
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    return { dispatched: false, reason: 'GITHUB_RUNNER_REPO must be owner/name.' };
  }

  try {
    const res = await fetch(
      `https://api.github.com/repos/${repo}/actions/workflows/run-tests.yml/dispatches`,
      {
        method: 'POST',
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Bearer ${token}`,
          'x-github-api-version': '2022-11-28',
          'content-type': 'application/json',
          'user-agent': 'proofpay-backend',
        },
        body: JSON.stringify({
          ref: process.env.GITHUB_RUNNER_REF?.trim() || 'main',
          inputs: {
            project_id: input.projectId,
            feature_id: input.featureId,
            repo_url: input.repoUrl,
            commit_hash: input.commitHash,
          },
        }),
      }
    );
    if (res.status === 204) return { dispatched: true };
    return { dispatched: false, reason: `GitHub responded ${res.status}.` };
  } catch (err) {
    return {
      dispatched: false,
      reason: `Could not reach GitHub: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
