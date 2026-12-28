/**
 * GitHub account link (SRS FR-1.5) through GitHub's OAuth web flow. The user
 * signs in on github.com; ProofPay only reads their public id and username to
 * prove the account is theirs. No scopes are requested and the access token is
 * used once and never stored.
 *
 *   GITHUB_OAUTH_CLIENT_ID / GITHUB_OAUTH_CLIENT_SECRET  from a GitHub OAuth App
 *   GITHUB_OAUTH_REDIRECT_URL  the app page GitHub returns to, e.g. https://app.example/profile/github
 *   GITHUB_OAUTH_BASE / GITHUB_API_BASE  override github.com (local tests only)
 */

export function isGithubOAuthConfigured(): boolean {
  return Boolean(
    process.env.GITHUB_OAUTH_CLIENT_ID?.trim() &&
      process.env.GITHUB_OAUTH_CLIENT_SECRET?.trim() &&
      process.env.GITHUB_OAUTH_REDIRECT_URL?.trim()
  );
}

const oauthBase = () => (process.env.GITHUB_OAUTH_BASE?.trim() || 'https://github.com').replace(/\/+$/, '');
const apiBase = () => (process.env.GITHUB_API_BASE?.trim() || 'https://api.github.com').replace(/\/+$/, '');

export function githubAuthorizeUrl(state: string): string {
  const url = new URL(`${oauthBase()}/login/oauth/authorize`);
  url.searchParams.set('client_id', process.env.GITHUB_OAUTH_CLIENT_ID!.trim());
  url.searchParams.set('redirect_uri', process.env.GITHUB_OAUTH_REDIRECT_URL!.trim());
  url.searchParams.set('state', state);
  url.searchParams.set('allow_signup', 'false');
  return url.toString();
}

export interface GithubIdentity {
  id: string;
  login: string;
  htmlUrl: string;
}

/** Exchanges the one-time code and reads who signed in. Throws a readable error. */
export async function exchangeGithubCode(code: string): Promise<GithubIdentity> {
  const tokenRes = await fetch(`${oauthBase()}/login/oauth/access_token`, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({
      client_id: process.env.GITHUB_OAUTH_CLIENT_ID!.trim(),
      client_secret: process.env.GITHUB_OAUTH_CLIENT_SECRET!.trim(),
      code,
      redirect_uri: process.env.GITHUB_OAUTH_REDIRECT_URL!.trim(),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const tokenBody = (await tokenRes.json().catch(() => ({}))) as { access_token?: string; error_description?: string };
  if (!tokenRes.ok || !tokenBody.access_token) {
    throw new Error(tokenBody.error_description ?? 'GitHub did not accept the sign-in code. Try linking again.');
  }

  const userRes = await fetch(`${apiBase()}/user`, {
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${tokenBody.access_token}`,
      'user-agent': 'proofpay-backend',
    },
    signal: AbortSignal.timeout(10_000),
  });
  const user = (await userRes.json().catch(() => ({}))) as { id?: number; login?: string; html_url?: string };
  if (!userRes.ok || !user.id || !user.login) throw new Error('Could not read the GitHub account.');
  return { id: String(user.id), login: user.login, htmlUrl: user.html_url ?? `https://github.com/${user.login}` };
}
