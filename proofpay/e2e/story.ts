/**
 * ProofPay end-to-end story (SRS Appendix A: online shop, 300 test tokens).
 *
 * Drives the REAL stack: backend API + Postgres, ProofPayEscrow on a local
 * chain, and the real test-runner scripts against a real git repo. Each
 * person acts with their own wallet, exactly as the web app would.
 *
 *   Login (80)        passes  -> client approves            -> developer paid
 *   Product list (100) passes -> client disputes one check -> reviewer pays developer
 *   Checkout (120)    fails "Cart total is correct" -> stays locked -> fix passes -> approved
 *
 * Needs (see README.md): hardhat node + deploy, `tsx db.ts`, backend running
 * with chain env. Configure with env vars below; defaults match the README.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { ethers } from 'ethers';

const API = process.env.API_URL ?? 'http://127.0.0.1:4000';
const RPC = process.env.RPC_URL ?? 'http://127.0.0.1:8545';
const ESCROW = process.env.ESCROW_CONTRACT_ADDRESS ?? '';
const TOKEN = process.env.TOKEN_ADDRESS ?? '';
const RUNNER_SECRET = process.env.TEST_RUNNER_SECRET ?? 'e2e-runner-secret';
const REPO_URL = 'https://github.com/northwind-demo/online-shop';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUNNER = path.resolve(HERE, '../test-runner');
// Run tsx's CLI through node directly: no shell, so arguments are never re-parsed.
const TSX_CLI = path.join(RUNNER, 'node_modules/tsx/dist/cli.mjs');

// Hardhat's well-known dev keys (valueless, local chain only).
const KEYS = {
  admin: '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80', // deployer: owner + attester
  client: '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
  developer: '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a',
  reviewer: '0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a',
};

const ESCROW_ABI = [
  'function createProject(address developer, address reviewer, address token, uint256 budget, uint256 reviewWindowSeconds, tuple(uint256 price, uint256 deadline, bytes32 specHash)[] featureInputs) returns (uint256)',
  'function acceptProject(uint256 projectId)',
  'function fundProject(uint256 projectId)',
  'function approveAndRelease(uint256 projectId, uint256 featureId)',
  'function openDispute(uint256 projectId, uint256 featureId, bytes32 checkIdHash)',
  'function resolveDispute(uint256 projectId, uint256 featureId, bool payDeveloper)',
  'function proposeMutualCancel(uint256 projectId, uint256 developerAmount)',
  'function disputeOpenedAt(uint256 projectId, uint256 featureId) view returns (uint256)',
  'function reportHashes(uint256 projectId, uint256 featureId) view returns (bytes32)',
  'function disputeFeeHeld(uint256 projectId, uint256 featureId) view returns (uint256)',
  'function requestDeadlineExtension(uint256 projectId, uint256 featureId, uint256 newDeadline)',
  'function respondDeadlineExtension(uint256 projectId, uint256 featureId, uint256 newDeadline, bool accept)',
  'function acceptMutualCancel(uint256 projectId, uint256 developerAmount)',
  'function getProject(uint256 projectId) view returns (tuple(address client, address developer, address reviewer, address token, uint256 budget, uint256 reviewWindow, uint256 featureCount, uint256 settledCount, bool clientAccepted, bool developerAccepted, uint8 state))',
  'function getFeature(uint256 projectId, uint256 featureId) view returns (tuple(uint256 price, uint256 deadline, bytes32 specHash, bytes32 latestCommitHash, bytes32 disputedCheckHash, uint256 reviewWindowEndsAt, uint8 state))',
  'event ProjectCreated(uint256 indexed projectId, address indexed client, address indexed developer, address reviewer, address token, uint256 budget, uint256 reviewWindow, uint256 featureCount)',
];
const TOKEN_ABI = [
  'function mint(address to, uint256 amount)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function balanceOf(address owner) view returns (uint256)',
];
const FEATURE_STATES = ['Pending', 'SubmittedFailed', 'Passed', 'Disputed', 'Paid', 'Refunded', 'Reclaimed', 'Cancelled'];

let step = 0;
const say = (msg: string) => console.log(`\n${++step}. ${msg}`);
const ok = (cond: unknown, msg: string) => {
  if (!cond) throw new Error(`FAILED: ${msg}`);
  console.log(`   ok - ${msg}`);
};

// ---------------------------------------------------------------------------

const provider = new ethers.JsonRpcProvider(RPC, undefined, { cacheTimeout: -1 });
const wallets = Object.fromEntries(
  Object.entries(KEYS).map(([k, key]) => [k, new ethers.NonceManager(new ethers.Wallet(key, provider))])
) as Record<keyof typeof KEYS, ethers.NonceManager>;
const addr = Object.fromEntries(
  Object.entries(KEYS).map(([k, key]) => [k, new ethers.Wallet(key).address])
) as Record<keyof typeof KEYS, string>;

const escrowAs = (who: keyof typeof KEYS) => new ethers.Contract(ESCROW, ESCROW_ABI, wallets[who]);
const tokenAs = (who: keyof typeof KEYS) => new ethers.Contract(TOKEN, TOKEN_ABI, wallets[who]);
const units = (n: number) => ethers.parseUnits(String(n), 6);
const escrowRead = () => new ethers.Contract(ESCROW, ESCROW_ABI, provider);

/** Same canonical JSON the runner and backend hash reports with (sorted keys, no undefined). */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

async function tx(p: Promise<ethers.ContractTransactionResponse>): Promise<string> {
  const t = await p;
  await t.wait();
  return t.hash;
}

const tokens: Partial<Record<keyof typeof KEYS, string>> = {};

async function api<T = any>(who: keyof typeof KEYS | null, method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${url}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(who && tokens[who] ? { authorization: `Bearer ${tokens[who]}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status}: ${data.error ?? 'error'}`);
  return data as T;
}

async function signIn(who: keyof typeof KEYS) {
  const wallet = new ethers.Wallet(KEYS[who]);
  const challenge = await api(null, 'GET', `/api/auth/nonce?wallet=${wallet.address}`);
  const signature = await wallet.signMessage(challenge.message);
  const res = await api(null, 'POST', '/api/auth/verify', { wallet: wallet.address, nonce: challenge.nonce, signature });
  tokens[who] = res.token;
  return res.user;
}

// ---------------------------------------------------------------------------
// The developer's repository: a tiny shop with plain-node tests.

function git(dir: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.email=dev@example.test', '-c', 'user.name=Developer', ...args], {
    cwd: dir,
    encoding: 'utf8',
  });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

function write(dir: string, file: string, content: string) {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), content);
}

function makeShopRepo(): { dir: string; buggyCommit: string; fixedCommit: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proofpay-shop-'));
  git(dir, 'init', '-q');
  const assert = "const assert = require('assert');\n";
  write(dir, 'src/auth.js', `const users = new Map();
exports.register = (email, pw) => { if (users.has(email)) return false; users.set(email, pw); return true; };
exports.login = (email, pw) => users.get(email) === pw;
`);
  write(dir, 'tests/register.test.js', `${assert}const a = require('../src/auth');\nassert.ok(a.register('maya@shop.test', 's3cret'));\nconsole.log('register ok');\n`);
  write(dir, 'tests/login.test.js', `${assert}const a = require('../src/auth');\na.register('dan@shop.test', 'pw');\nassert.ok(a.login('dan@shop.test', 'pw'));\nconsole.log('login ok');\n`);
  write(dir, 'tests/wrong-password.test.js', `${assert}const a = require('../src/auth');\na.register('eve@shop.test', 'right');\nassert.ok(!a.login('eve@shop.test', 'wrong'));\nconsole.log('wrong password refused');\n`);
  write(dir, 'src/products.js', `const all = [{ name: 'Coffee mug' }, { name: 'Tea pot' }, { name: 'Coffee beans' }];
exports.list = () => all;
exports.search = (q) => all.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
`);
  write(dir, 'tests/products.test.js', `${assert}const p = require('../src/products');\nassert.strictEqual(p.list().length, 3);\nconsole.log('all products shown');\n`);
  write(dir, 'tests/search.test.js', `${assert}const p = require('../src/products');\nassert.deepStrictEqual(p.search('coffee').map((x) => x.name), ['Coffee mug', 'Coffee beans']);\nconsole.log('search ok');\n`);
  // Checkout with a bug: forgets quantity.
  write(dir, 'src/checkout.js', `const orders = [];
exports.total = (cart) => cart.reduce((s, i) => s + i.price, 0);
exports.placeOrder = (cart) => { orders.push({ cart, total: exports.total(cart) }); return orders.length; };
exports.orders = () => orders;
`);
  write(dir, 'tests/cart-total.test.js', `${assert}const c = require('../src/checkout');\nassert.strictEqual(c.total([{ price: 5, qty: 2 }, { price: 3, qty: 1 }]), 13);\nconsole.log('cart total ok');\n`);
  write(dir, 'tests/order-saved.test.js', `${assert}const c = require('../src/checkout');\nc.placeOrder([{ price: 5, qty: 1 }]);\nassert.strictEqual(c.orders().length, 1);\nconsole.log('order saved');\n`);
  git(dir, 'add', '.');
  git(dir, 'commit', '-qm', 'Shop: auth, products, checkout');
  const buggyCommit = git(dir, 'rev-parse', 'HEAD');
  write(dir, 'src/checkout.js', fs.readFileSync(path.join(dir, 'src/checkout.js'), 'utf8').replace('s + i.price', 's + i.price * (i.qty ?? 1)'));
  git(dir, 'commit', '-qam', 'Fix cart total: include quantity');
  return { dir, buggyCommit, fixedCommit: git(dir, 'rev-parse', 'HEAD') };
}

// ---------------------------------------------------------------------------
// What the GitHub workflow does, run locally: verify -> checkout -> run -> report -> send.

let runId = Math.floor(Date.now() / 1000);
function runRunner(projectId: string, featureId: string, repoDir: string, commit: string): void {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'proofpay-run-'));
  const target = path.join(work, 'target');
  spawnSync('git', ['clone', '-q', repoDir, target]);
  git(target, '-c', 'advice.detachedHead=false', 'checkout', '-q', commit);
  const env = {
    ...process.env,
    PROOFPAY_API_URL: API,
    TEST_RUNNER_SECRET: RUNNER_SECRET,
    GITHUB_RUN_ID: String(++runId),
    GITHUB_RUN_ATTEMPT: '1',
  };
  const run = (script: string, ...args: string[]) => {
    const r = spawnSync(process.execPath, [TSX_CLI, path.join(RUNNER, 'scripts', script), ...args], {
      cwd: work,
      env,
      encoding: 'utf8',
    });
    if (r.status !== 0) throw new Error(`${script} failed:\n${r.stdout}\n${r.stderr}`);
    return r.stdout;
  };
  run('verify-tests.ts', '--project', projectId, '--feature', featureId, '--repo', REPO_URL, '--commit', commit);
  const out = run('run-checks.ts', '--target', 'target', '--sandbox', 'none', '--install', 'none');
  for (const line of out.split('\n').filter((l) => /^(PASS|FAIL) /.test(l))) console.log(`     runner: ${line}`);
  run('build-report.ts', '--resolved-commit', commit);
  run('send-result.ts');
}

// ---------------------------------------------------------------------------

async function chainFeatureState(onChainId: string, index: number): Promise<string> {
  const f = await new ethers.Contract(ESCROW, ESCROW_ABI, provider).getFeature(BigInt(onChainId), BigInt(index));
  return FEATURE_STATES[Number(f.state)];
}

async function main() {
  if (!ESCROW || !TOKEN) throw new Error('Set ESCROW_CONTRACT_ADDRESS and TOKEN_ADDRESS (from scripts/deploy.ts).');
  const repo = makeShopRepo();
  // Balances are checked relative to the start, so the story can rerun on the same chain.
  const devStart: bigint = await tokenAs('client').balanceOf(addr.developer);
  const escrowStart: bigint = await tokenAs('client').balanceOf(ESCROW);

  say('Everyone signs in with their wallet (signed login message, no password)');
  const adminUser = await signIn('admin');
  ok(adminUser.role === 'admin', 'deployer wallet is admin via ADMIN_WALLETS');
  await signIn('client');
  await signIn('developer');
  await api('client', 'PUT', '/api/users/me', {
    role: 'client', displayName: 'Maya (Northwind Goods)', bio: 'Small online shop',
    notifications: { email: 'maya@northwind.test', emailEnabled: true },
  });
  await api('developer', 'PUT', '/api/users/me', { role: 'developer', displayName: 'Daniel Ortiz', skills: ['Node.js', 'Testing'] });
  ok(true, 'client and developer onboarded');

  say('Admin approves the reviewer (on-chain approval was done by the deploy script)');
  await api('admin', 'POST', '/api/users/reviewers', { wallet: addr.reviewer, displayName: 'Elena Novak', specialty: 'Web QA' });
  await signIn('reviewer');
  ok(true, 'reviewer approved and signed in');

  say('Client creates the project: 3 features, prices, deadlines and agreed checks');
  const deadline = new Date(Date.now() + 10 * 86_400_000).toISOString();
  const feature = (title: string, price: number, checks: Array<[string, string]>) => ({
    title,
    description: `${title} for the Northwind online shop`,
    price: String(price),
    deadline,
    checks: checks.map(([name, file]) => ({ name, description: name, command: `node tests/${file}` })),
  });
  const { project: created } = await api('client', 'POST', '/api/projects', {
    title: 'Online shop for a small business',
    summary: 'Sign-up, product list and checkout, paid one feature at a time.',
    repoUrl: REPO_URL,
    developerWallet: addr.developer,
    reviewerWallet: addr.reviewer,
    reviewWindowDays: 5,
    budget: '300',
    features: [
      feature('User sign-up and login', 80, [['Register works', 'register.test.js'], ['Login works', 'login.test.js'], ['Wrong password is refused', 'wrong-password.test.js']]),
      feature('Product list page', 100, [['Shows all products', 'products.test.js'], ['Search returns matching items', 'search.test.js']]),
      feature('Checkout page', 120, [['Cart total is correct', 'cart-total.test.js'], ['Order is saved', 'order-saved.test.js']]),
    ],
  });
  const pid: string = created.id;
  ok(created.state === 'Draft' && created.features.length === 3, `project ${pid} created as Draft`);

  say('Developer accepts; the agreement locks');
  const { project: agreed } = await api('developer', 'POST', `/api/projects/${pid}/accept`);
  ok(agreed.state === 'Agreed', 'both sides accepted -> Agreed (terms immutable)');
  await api('client', 'PUT', `/api/projects/${pid}/features`, { budget: '300', features: [] }).then(
    () => { throw new Error('locked agreement was editable'); },
    (err: Error) => ok(/409/.test(err.message), 'editing the locked agreement is refused')
  );

  say('Client registers the agreement on-chain; developer confirms on-chain');
  const fs3 = agreed.features as Array<{ id: string; price: string; deadline: string; specHash: string; order: number }>;
  const createTx = await escrowAs('client').createProject(
    addr.developer, addr.reviewer, TOKEN, units(300), 5n * 86_400n,
    fs3.map((f) => ({ price: units(Number(f.price)), deadline: BigInt(Math.floor(new Date(f.deadline).getTime() / 1000)), specHash: f.specHash }))
  );
  const receipt = await createTx.wait();
  const iface = new ethers.Interface(ESCROW_ABI);
  const onChainId = receipt!.logs.map((l: ethers.Log) => { try { return iface.parseLog(l); } catch { return null; } })
    .find((l: ethers.LogDescription | null) => l?.name === 'ProjectCreated')!.args.projectId.toString();
  await api('client', 'POST', `/api/projects/${pid}/link-chain`, { onChainProjectId: onChainId, txHash: createTx.hash });
  ok(true, `backend verified on-chain agreement #${onChainId} matches the locked terms`);
  await tx(escrowAs('developer').acceptProject(BigInt(onChainId)));
  ok(true, 'developer confirmed on-chain');

  say('Client gets test tokens and funds the full 300');
  await tx(tokenAs('client').mint(addr.client, units(300)));
  await tx(tokenAs('client').approve(ESCROW, units(300)));
  // On-chain reputation before any money moves; checked as a difference so reruns still pass.
  const repBefore = {
    dev: (await api(null, 'GET', `/api/records/${addr.developer}`)).onChain,
    client: (await api(null, 'GET', `/api/records/${addr.client}`)).onChain,
  };
  const fundTx = await tx(escrowAs('client').fundProject(BigInt(onChainId)));
  const { project: funded } = await api('client', 'POST', `/api/projects/${pid}/fund`, {
    fundingTxHash: fundTx, lockedAmount: '300', onChainProjectId: onChainId,
  });
  const escrowBal = await tokenAs('client').balanceOf(ESCROW);
  ok(funded.state === 'Funded' && escrowBal - escrowStart === units(300), 'AT-1: contract holds exactly 300; project Funded');

  const [login, products, checkout] = fs3.map((f) => f.id);

  say('Login feature: developer submits, runner tests it, client approves');
  const sub = await api('developer', 'POST', `/api/projects/${pid}/features/${login}/submit`, { repoUrl: REPO_URL, commitHash: repo.fixedCommit });
  ok(sub.testRun?.dispatched === false, 'submission saved (GitHub dispatch not configured locally, so we run the runner here)');
  runRunner(pid, login, repo.dir, repo.fixedCommit);
  ok((await chainFeatureState(onChainId, 0)) === 'Passed', 'AT-2: all checks passed; result relayed on-chain -> Passed, review window open');
  const approveTx = await tx(escrowAs('client').approveAndRelease(BigInt(onChainId), 0n));
  await api('client', 'POST', `/api/projects/${pid}/features/${login}/release`, { txHash: approveTx });
  ok((await tokenAs('client').balanceOf(addr.developer)) - devStart === units(80), 'AT-4: developer received exactly 80');

  say('Checkout feature: first commit fails a check and stays locked');
  await api('developer', 'POST', `/api/projects/${pid}/features/${checkout}/submit`, { repoUrl: REPO_URL, commitHash: repo.buggyCommit });
  runRunner(pid, checkout, repo.dir, repo.buggyCommit);
  const { project: afterFail } = await api('client', 'GET', `/api/projects/${pid}`);
  const failedReport = afterFail.features[2].reports[0];
  const failedCheck = failedReport.checksJson.checks.find((c: { passed: boolean }) => !c.passed);
  ok(
    (await chainFeatureState(onChainId, 2)) === 'SubmittedFailed' && failedCheck?.name === 'Cart total is correct',
    'AT-3: "Cart total is correct" failed; 120 stays locked; both sides see the same report'
  );
  // staticCall: simulate only, so the expected revert does not consume a wallet nonce.
  await escrowAs('client').approveAndRelease.staticCall(BigInt(onChainId), 2n).then(
    () => { throw new Error('failed feature was payable'); },
    () => ok(true, 'client cannot pay out a failed feature')
  );

  say('Developer fixes it and resubmits; client approves');
  await api('developer', 'POST', `/api/projects/${pid}/features/${checkout}/submit`, { repoUrl: REPO_URL, commitHash: repo.fixedCommit });
  runRunner(pid, checkout, repo.dir, repo.fixedCommit);
  ok((await chainFeatureState(onChainId, 2)) === 'Passed', 'fixed commit passes');
  const approve2 = await tx(escrowAs('client').approveAndRelease(BigInt(onChainId), 2n));
  await api('client', 'POST', `/api/projects/${pid}/features/${checkout}/release`, { txHash: approve2 });
  ok((await tokenAs('client').balanceOf(addr.developer)) - devStart === units(200), 'developer now has 200');

  say('Product list: passes, but the client disputes one named check');
  await api('developer', 'POST', `/api/projects/${pid}/features/${products}/submit`, { repoUrl: REPO_URL, commitHash: repo.fixedCommit });
  runRunner(pid, products, repo.dir, repo.fixedCommit);
  const checkName = 'Search returns matching items';
  // FR-7.9: the client stakes the agreed 2% dispute fee (2 of the feature's 100).
  await tx(tokenAs('client').mint(addr.client, units(2)));
  await tx(tokenAs('client').approve(ESCROW, units(2)));
  const clientBeforeDispute: bigint = await tokenAs('client').balanceOf(addr.client);
  const disputeTx = await tx(escrowAs('client').openDispute(BigInt(onChainId), 1n, ethers.id(checkName)));
  const { dispute } = await api('client', 'POST', '/api/disputes', {
    projectId: pid, featureId: products, checkName, reason: 'Search should also match product descriptions.', txHash: disputeTx,
  });
  ok((await chainFeatureState(onChainId, 1)) === 'Disputed', 'AT-6: only this feature is frozen');
  ok(Number(dispute.feeAmount) === 2 &&
    clientBeforeDispute - (await tokenAs('client').balanceOf(addr.client)) === units(2) &&
    (await escrowRead().disputeFeeHeld(BigInt(onChainId), 1n)) === units(2),
    'FR-7.9: the client staked the agreed dispute fee of 2 (2% of the feature), held by the contract');

  say('Reviewer rules: the named check was met as agreed, so pay the developer');
  const { disputes } = await api('reviewer', 'GET', '/api/disputes');
  ok(disputes.some((d: { id: string }) => d.id === dispute.id), 'dispute is in the reviewer queue');
  const resolveTx = await tx(escrowAs('reviewer').resolveDispute(BigInt(onChainId), 1n, true));
  await api('reviewer', 'POST', `/api/disputes/${dispute.id}/resolve`, {
    decision: 'pay_developer', resolutionNote: 'The agreed check only covers names; descriptions would be a new feature.', txHash: resolveTx,
  });
  ok((await tokenAs('client').balanceOf(addr.developer)) - devStart === units(302),
    'developer has all 300, plus the 2 dispute fee because the reviewer rejected the dispute');

  say('Everything settled; public records reflect it');
  const { project: done } = await api('client', 'GET', `/api/projects/${pid}`);
  ok(done.state === 'Completed', 'project Completed');
  ok((await tokenAs('client').balanceOf(ESCROW)) === escrowStart, 'escrow back to its starting balance: every token accounted for');
  const record = await api(null, 'GET', `/api/records/${addr.developer}`);
  ok(
    record.summary.paidCount >= 3 && record.summary.disputesWon >= 1 && record.summary.projectsCompleted >= 1,
    `developer record: 3 paid, 1 dispute won, 1 project completed (on-time ${record.summary.onTimeRate}%)`
  );
  const clientRecord = await api(null, 'GET', `/api/records/${addr.client}`);
  ok(clientRecord.summary.disputesLost >= 1, 'client record shows the lost dispute');
  ok(!JSON.stringify(record).includes('Northwind'), 'FR-8.3: public record has no private project details');

  // FR-8.1 / FR-8.2: the contract's own counters, served by the backend straight from the chain.
  const delta = (after: Record<string, number>, before: Record<string, number>) =>
    Object.fromEntries(Object.keys(after).map((k) => [k, after[k] - before[k]]));
  const devDelta = delta(record.onChain.developer, repBefore.dev.developer);
  const clientDelta = delta(clientRecord.onChain.client, repBefore.client.client);
  ok(
    JSON.stringify(devDelta) === JSON.stringify({ featuresDelivered: 3, featuresPaid: 3, disputesWon: 1, disputesLost: 0 }),
    `FR-8.1: contract recorded the developer's 3 delivered, 3 paid, 1 dispute won (${JSON.stringify(devDelta)})`
  );
  ok(
    JSON.stringify(clientDelta) === JSON.stringify({ projectsFunded: 1, featuresPaidOnTime: 2, disputesOpened: 1, disputesLost: 1 }),
    `FR-8.2: contract recorded the client's 1 funded, 2 paid on time, 1 dispute opened and lost (${JSON.stringify(clientDelta)})`
  );

  say('A second project ends early by mutual agreement (FR-6.3)');
  const { project: p2 } = await api('client', 'POST', '/api/projects', {
    title: 'Shop newsletter',
    summary: 'Signup form and a weekly email, cancelled early when plans change.',
    repoUrl: REPO_URL,
    developerWallet: addr.developer,
    reviewerWallet: addr.reviewer,
    reviewWindowDays: 5,
    budget: '150',
    features: [
      feature('Newsletter signup form', 50, [['Register works', 'register.test.js']]),
      feature('Weekly email', 100, [['Login works', 'login.test.js']]),
    ],
  });
  const { project: p2Agreed } = await api('developer', 'POST', `/api/projects/${p2.id}/accept`);
  const p2Features = p2Agreed.features as Array<{ price: string; deadline: string; specHash: string }>;
  const p2Create = await escrowAs('client').createProject(
    addr.developer, addr.reviewer, TOKEN, units(150), 5n * 86_400n,
    p2Features.map((f) => ({ price: units(Number(f.price)), deadline: BigInt(Math.floor(new Date(f.deadline).getTime() / 1000)), specHash: f.specHash }))
  );
  const p2Receipt = await p2Create.wait();
  const p2ChainId = p2Receipt!.logs.map((l: ethers.Log) => { try { return iface.parseLog(l); } catch { return null; } })
    .find((l: ethers.LogDescription | null) => l?.name === 'ProjectCreated')!.args.projectId.toString();
  await api('client', 'POST', `/api/projects/${p2.id}/link-chain`, { onChainProjectId: p2ChainId, txHash: p2Create.hash });
  await tx(escrowAs('developer').acceptProject(BigInt(p2ChainId)));
  await tx(tokenAs('client').mint(addr.client, units(150)));
  await tx(tokenAs('client').approve(ESCROW, units(150)));
  const p2Fund = await tx(escrowAs('client').fundProject(BigInt(p2ChainId)));
  await api('client', 'POST', `/api/projects/${p2.id}/fund`, { fundingTxHash: p2Fund, lockedAmount: '150', onChainProjectId: p2ChainId });
  ok(true, 'second project funded with 150');

  const devBeforeCancel: bigint = await tokenAs('client').balanceOf(addr.developer);
  const clientBeforeCancel: bigint = await tokenAs('client').balanceOf(addr.client);
  await api('developer', 'POST', `/api/projects/${p2.id}/mutual-cancel`, { developerAmount: '40' }).then(
    () => { throw new Error('offer accepted without an on-chain transaction'); },
    (err: Error) => ok(/400/.test(err.message), 'backend refuses an offer that was not made on-chain')
  );
  const offerTx = await tx(escrowAs('developer').proposeMutualCancel(BigInt(p2ChainId), units(40)));
  const { project: offered } = await api('developer', 'POST', `/api/projects/${p2.id}/mutual-cancel`, { developerAmount: '40', txHash: offerTx });
  ok(offered.cancelProposal?.proposedBy === 'developer' && offered.cancelProposal?.developerAmount === '40',
    'developer offered: 40 to the developer, 110 back to the client (backend checked the on-chain offer)');
  await api('client', 'POST', `/api/projects/${p2.id}/mutual-cancel`, { developerAmount: '60', txHash: offerTx }).then(
    () => { throw new Error('a different split was accepted against the on-chain offer'); },
    (err: Error) => ok(/409/.test(err.message), 'a split that differs from the on-chain offer is refused')
  );
  const acceptTx = await tx(escrowAs('client').acceptMutualCancel(BigInt(p2ChainId), units(40)));
  const { project: ended } = await api('client', 'POST', `/api/projects/${p2.id}/mutual-cancel/accept`, { txHash: acceptTx });
  const chainP2 = await new ethers.Contract(ESCROW, ESCROW_ABI, provider).getProject(BigInt(p2ChainId));
  ok(ended.state === 'Cancelled' && Number(chainP2.state) === 5, 'project Cancelled in the database and on-chain');
  ok(
    ended.features.every((f: { state: string }) => f.state === 'Cancelled') &&
      (await chainFeatureState(p2ChainId, 0)) === 'Cancelled' && (await chainFeatureState(p2ChainId, 1)) === 'Cancelled',
    'both unfinished features closed'
  );
  ok(
    (await tokenAs('client').balanceOf(addr.developer)) - devBeforeCancel === units(40) &&
      (await tokenAs('client').balanceOf(addr.client)) - clientBeforeCancel === units(110),
    'contract paid exactly 40 to the developer and 110 back to the client'
  );
  ok((await tokenAs('client').balanceOf(ESCROW)) === escrowStart, 'escrow back to its starting balance again');

  say('Notifications: everyone was told about what concerns them (FR-9.1, FR-9.2)');
  const inbox = async (who: keyof typeof KEYS) =>
    (await api<{ notifications: Array<{ kind: string; title: string; projectId: string | null }>; unread: number }>(who, 'GET', '/api/notifications'));
  const kindsFor = async (who: keyof typeof KEYS) =>
    new Set((await inbox(who)).notifications.filter((n) => n.projectId === pid).map((n) => n.kind));
  const devKinds = await kindsFor('developer');
  const clientKinds = await kindsFor('client');
  const reviewerKinds = await kindsFor('reviewer');
  const has = (set: Set<string>, ...kinds: string[]) => kinds.every((k) => set.has(k));
  ok(has(devKinds, 'Invitation', 'Funding', 'TestResult', 'Dispute', 'Decision', 'Payment'),
    `developer: invitation, funding, test results, dispute, decision, payment (${[...devKinds].join(', ')})`);
  ok(has(clientKinds, 'Agreement', 'Submission', 'TestResult', 'Decision') && !clientKinds.has('Dispute'),
    `client: agreement, submissions, test results, decision; not their own dispute (${[...clientKinds].join(', ')})`);
  ok(has(reviewerKinds, 'Invitation', 'Dispute'), `reviewer: proposed as reviewer, dispute to decide (${[...reviewerKinds].join(', ')})`);
  await api('developer', 'POST', '/api/notifications/read', { all: true });
  ok((await inbox('developer')).unread === 0, 'developer marked everything read');
  // Emails go out in the background, so give them a moment before checking.
  let clientEmailed = false;
  for (let i = 0; i < 20 && !clientEmailed; i++) {
    const items = (await inbox('client')).notifications as Array<{ kind: string; projectId: string | null; emailed: boolean }>;
    clientEmailed = items.some((n) => n.projectId === pid && n.kind === 'TestResult' && n.emailed);
    if (!clientEmailed) await new Promise((r) => setTimeout(r, 250));
  }
  ok(clientEmailed, 'client, who turned email on, was also emailed');
  const othersEmailed = (await Promise.all((['developer', 'reviewer'] as const).map(inbox)))
    .flatMap((b) => b.notifications as Array<{ emailed: boolean }>).filter((n) => n.emailed).length;
  ok(othersEmailed === 0, 'nobody who left email off was emailed');

  say('Reviewer does not decide within 7 days: the fallback pays the developer (FR-7.7)');
  const { project: p3 } = await api('client', 'POST', '/api/projects', {
    title: 'Gift wrap option', summary: 'One small feature, disputed and then left undecided.', repoUrl: REPO_URL,
    developerWallet: addr.developer, reviewerWallet: addr.reviewer, reviewWindowDays: 5, budget: '60',
    features: [feature('Gift wrap checkbox', 60, [['Login works', 'login.test.js']])],
  });
  const { project: p3Agreed } = await api('developer', 'POST', `/api/projects/${p3.id}/accept`);
  const p3f = p3Agreed.features[0] as { id: string; price: string; deadline: string; specHash: string };
  const p3Create = await escrowAs('client').createProject(addr.developer, addr.reviewer, TOKEN, units(60), 5n * 86_400n,
    [{ price: units(60), deadline: BigInt(Math.floor(new Date(p3f.deadline).getTime() / 1000)), specHash: p3f.specHash }]);
  const p3Receipt = await p3Create.wait();
  const p3ChainId = p3Receipt!.logs.map((l: ethers.Log) => { try { return iface.parseLog(l); } catch { return null; } })
    .find((l: ethers.LogDescription | null) => l?.name === 'ProjectCreated')!.args.projectId.toString();
  await api('client', 'POST', `/api/projects/${p3.id}/link-chain`, { onChainProjectId: p3ChainId, txHash: p3Create.hash });
  await tx(escrowAs('developer').acceptProject(BigInt(p3ChainId)));
  await tx(tokenAs('client').mint(addr.client, units(61.2)));
  await tx(tokenAs('client').approve(ESCROW, units(61.2))); // budget + 2% dispute fee
  const p3Fund = await tx(escrowAs('client').fundProject(BigInt(p3ChainId)));
  await api('client', 'POST', `/api/projects/${p3.id}/fund`, { fundingTxHash: p3Fund, lockedAmount: '60', onChainProjectId: p3ChainId });
  await api('developer', 'POST', `/api/projects/${p3.id}/features/${p3f.id}/submit`, { repoUrl: REPO_URL, commitHash: repo.fixedCommit });
  runRunner(p3.id, p3f.id, repo.dir, repo.fixedCommit);
  const p3DisputeTx = await tx(escrowAs('client').openDispute(BigInt(p3ChainId), 0n, ethers.id('Login works')));
  const { dispute: d3 } = await api('client', 'POST', '/api/disputes', {
    projectId: p3.id, featureId: p3f.id, checkName: 'Login works', reason: 'Login should remember the user for a week.', txHash: p3DisputeTx,
  });
  ok(Boolean(d3.reviewerDeadline), `dispute opened; the reviewer must decide by ${d3.reviewerDeadline}`);
  await api('developer', 'POST', `/api/disputes/${d3.id}/timeout`, {}).then(
    () => { throw new Error('fallback applied before 7 days'); },
    (err: Error) => ok(/409/.test(err.message), 'the fallback cannot be applied while the reviewer still has time')
  );

  // Move the local chain's clock past the 7 days, then put it back afterwards so the
  // story can be run again on the same chain (feature deadlines are based on real time).
  const snapshot: string = await provider.send('evm_snapshot', []);
  await provider.send('evm_increaseTime', [7 * 86_400 + 60]);
  await provider.send('evm_mine', []);
  const devBeforeFallback: bigint = await tokenAs('client').balanceOf(addr.developer);
  const clientBeforeFallback: bigint = await tokenAs('client').balanceOf(addr.client);
  const { dispute: d3Closed } = await api('developer', 'POST', `/api/disputes/${d3.id}/timeout`, {});
  ok(d3Closed.status === 'TimedOutPayDeveloper', 'developer applied the fallback; the backend relayed applyReviewerTimeout');
  ok((await chainFeatureState(p3ChainId, 0)) === 'Paid' &&
    (await tokenAs('client').balanceOf(addr.developer)) - devBeforeFallback === units(60),
    'all checks had passed, so the contract paid the developer exactly 60');
  ok((await tokenAs('client').balanceOf(addr.client)) - clientBeforeFallback === units(1.2),
    'nobody ruled against the client, so their 1.2 dispute fee came back');
  const decision = (await inbox('client')).notifications.find((n) => n.projectId === p3.id && n.kind === 'Decision');
  ok(Boolean(decision), `client was told: "${decision?.title}"`);

  say('Reviewer decision history is public, without private details (FR-7.8)');
  const reviewerRecord = await api(null, 'GET', `/api/records/${addr.reviewer}`);
  const outcomes = reviewerRecord.reviewer.decisions.map((d: { outcome: string }) => d.outcome);
  ok(outcomes.includes('paid_developer') && outcomes.includes('no_decision_fallback') && reviewerRecord.reviewer.summary.missedDeadline >= 1,
    `history lists the ruling and the missed deadline (${reviewerRecord.reviewer.summary.decided} decided, ${reviewerRecord.reviewer.summary.missedDeadline} missed, average ${reviewerRecord.reviewer.summary.averageDaysToDecide} days)`);
  const publicText = JSON.stringify(reviewerRecord.reviewer);
  ok(!publicText.includes('Search returns') && !publicText.includes('descriptions would be') && !publicText.includes('Login should'),
    'no check names, reasons or ruling notes are public');
  await provider.send('evm_revert', [snapshot]);

  say('Fees and the attester key are public and fixed per agreement (NFR-9, SRS 5.6, SRS 9)');
  const { settings } = await api(null, 'GET', '/api/settings/chain');
  ok(settings.chainEnabled && settings.platformFeeBps === 0 && settings.disputeFeeBps === 200 && settings.maxPlatformFeeBps === 500,
    'read from the contract: platform fee 0% (cap 5%), dispute fee 2% (cap 10%)');
  ok(settings.attester.toLowerCase() === addr.admin.toLowerCase() && settings.pendingAttester === null && settings.attesterChangeDelaySeconds === 2 * 86_400,
    'attester is the deployer key; no change announced; a change needs a 2-day public delay');
  ok(done.platformFeeBps === 0 && done.disputeFeeBps === 200, 'the project shows the fees both sides agreed to');

  say('Every signed result points to a stored report anyone on the project can check (SRS 3, SRS 5.6 rule 4)');
  const loginReport = done.features[0].reports[0] as { reportHash: string; reportUri: string };
  const onChainReportHash: string = await escrowRead().reportHashes(BigInt(onChainId), 0n);
  ok(loginReport.reportHash === onChainReportHash && loginReport.reportUri === `local:${onChainReportHash}`,
    `the contract recorded the same report hash the backend stored (${onChainReportHash.slice(0, 18)}…)`);
  const stored = await api('reviewer', 'GET', `/api/reports/${onChainReportHash}`);
  const { reportHash: _h, ...storedBody } = stored.report;
  const recomputed = ethers.id(canonicalJson(storedBody));
  ok(recomputed === onChainReportHash, `the stored report hashes to exactly the on-chain value, so it cannot have been changed (${recomputed.slice(0, 18)}…)`);
  ok(stored.report.checks.length === done.features[0].checks.length && stored.report.commitHash === repo.fixedCommit,
    `it holds every agreed check (${stored.report.checks.length}) for the commit that was tested`);
  await api(null, 'GET', `/api/reports/${onChainReportHash}`).then(
    () => { throw new Error('report readable without signing in'); },
    (err: Error) => ok(/401/.test(err.message), 'reports are not public: signing in as a project member is required')
  );

  say('Developer asks for more time; the client accepts (FR-6.4)');
  const { project: p4 } = await api('client', 'POST', '/api/projects', {
    title: 'Gift cards', summary: 'One feature whose deadline moves by agreement.', repoUrl: REPO_URL,
    developerWallet: addr.developer, reviewerWallet: addr.reviewer, reviewWindowDays: 5, budget: '40',
    features: [feature('Gift card balance', 40, [['Login works', 'login.test.js']])],
  });
  const { project: p4Agreed } = await api('developer', 'POST', `/api/projects/${p4.id}/accept`);
  const p4f = p4Agreed.features[0] as { id: string; deadline: string; specHash: string };
  const p4Create = await escrowAs('client').createProject(addr.developer, addr.reviewer, TOKEN, units(40), 5n * 86_400n,
    [{ price: units(40), deadline: BigInt(Math.floor(new Date(p4f.deadline).getTime() / 1000)), specHash: p4f.specHash }]);
  const p4ChainId = (await p4Create.wait())!.logs.map((l: ethers.Log) => { try { return iface.parseLog(l); } catch { return null; } })
    .find((l: ethers.LogDescription | null) => l?.name === 'ProjectCreated')!.args.projectId.toString();
  await api('client', 'POST', `/api/projects/${p4.id}/link-chain`, { onChainProjectId: p4ChainId, txHash: p4Create.hash });
  await tx(escrowAs('developer').acceptProject(BigInt(p4ChainId)));
  await tx(tokenAs('client').mint(addr.client, units(40)));
  await tx(tokenAs('client').approve(ESCROW, units(40)));
  const p4Fund = await tx(escrowAs('client').fundProject(BigInt(p4ChainId)));
  await api('client', 'POST', `/api/projects/${p4.id}/fund`, { fundingTxHash: p4Fund, lockedAmount: '40', onChainProjectId: p4ChainId });

  const newDeadlineSec = Math.floor(new Date(p4f.deadline).getTime() / 1000) + 5 * 86_400;
  const newDeadlineIso = new Date(newDeadlineSec * 1000).toISOString();
  await api('developer', 'POST', `/api/projects/${p4.id}/features/${p4f.id}/extension`, { newDeadline: newDeadlineIso, reason: 'Waiting for the card provider sandbox.' }).then(
    () => { throw new Error('extension recorded without an on-chain request'); },
    (err: Error) => ok(/400/.test(err.message), 'backend wants the on-chain request first')
  );
  const extTx = await tx(escrowAs('developer').requestDeadlineExtension(BigInt(p4ChainId), 0n, BigInt(newDeadlineSec)));
  const { feature: requested } = await api('developer', 'POST', `/api/projects/${p4.id}/features/${p4f.id}/extension`, {
    newDeadline: newDeadlineIso, reason: 'Waiting for the card provider sandbox.', txHash: extTx,
  });
  ok(new Date(requested.extensionRequestedDeadline).getTime() === newDeadlineSec * 1000, 'request recorded after the backend checked it on-chain');
  ok((await inbox('client')).notifications.some((n) => n.projectId === p4.id && n.kind === 'Extension'), 'client was notified');
  const answerTx = await tx(escrowAs('client').respondDeadlineExtension(BigInt(p4ChainId), 0n, BigInt(newDeadlineSec), true));
  const { feature: extended } = await api('client', 'POST', `/api/projects/${p4.id}/features/${p4f.id}/extension/respond`, { accept: true, txHash: answerTx });
  const chainP4f = await escrowRead().getFeature(BigInt(p4ChainId), 0n);
  ok(new Date(extended.deadline).getTime() === newDeadlineSec * 1000 && chainP4f.deadline === BigInt(newDeadlineSec) && extended.extensionRequestedDeadline === null,
    'client accepted: the deadline moved by 5 days in the contract and in the app');
  ok((await inbox('developer')).notifications.some((n) => n.projectId === p4.id && n.title.startsWith('Extension accepted')), 'developer was told');

  // A report altered after it was built never gets signed.
  await api('developer', 'POST', `/api/projects/${p4.id}/features/${p4f.id}/submit`, { repoUrl: REPO_URL, commitHash: repo.fixedCommit });
  const forged = await fetch(`${API}/api/projects/${p4.id}/features/${p4f.id}/report`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-runner-secret': RUNNER_SECRET },
    body: JSON.stringify({ report: { ...stored.report, projectId: p4.id, featureId: p4f.id } }),
  });
  ok(forged.status === 422 && (await forged.json()).code === 'REPORT_HASH_MISMATCH', 'a report changed after hashing is refused before signing');

  say('Public record shows a project ended early, with the agreed split (FR-6.3, FR-8.3)');
  const devRecordNow = await api(null, 'GET', `/api/records/${addr.developer}`);
  const endedSplit = devRecordNow.endedEarly.find((e: { reference: string }) => e.reference === `Escrow #${p2.id.slice(-6).toUpperCase()}`);
  ok(endedSplit && Number(endedSplit.developerAmount) === 40 && Number(endedSplit.clientAmount) === 110 && endedSplit.role === 'developer',
    'developer record: ended early, 40 to the developer and 110 back to the client');
  ok(!JSON.stringify(devRecordNow.endedEarly).includes('newsletter'), 'no project title is shown');

  say('Developer links their GitHub account by signing in with GitHub (FR-1.5)');
  // A stand-in for github.com: one valid code, one account.
  const fakeGithub = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.method === 'POST' && req.url === '/login/oauth/access_token') {
        const b = JSON.parse(raw || '{}');
        const good = b.client_id === 'e2e-github-client' && b.client_secret === 'e2e-github-secret' && b.code === 'good-code';
        res.end(JSON.stringify(good ? { access_token: 'gh-token-1', token_type: 'bearer' } : { error: 'bad_verification_code', error_description: 'The code is incorrect or expired.' }));
      } else if (req.method === 'GET' && req.url === '/user' && req.headers.authorization === 'Bearer gh-token-1') {
        res.end(JSON.stringify({ id: 424242, login: 'daniel-ortiz', html_url: 'https://github.com/daniel-ortiz' }));
      } else {
        res.statusCode = 401;
        res.end(JSON.stringify({ message: 'Bad credentials' }));
      }
    });
  });
  await new Promise<void>((r) => fakeGithub.listen(4556, '127.0.0.1', r));
  try {
    const { authorizeUrl } = await api('developer', 'POST', '/api/users/me/github/start', {});
    const authUrl = new URL(authorizeUrl);
    const devState = authUrl.searchParams.get('state')!;
    ok(authUrl.pathname === '/login/oauth/authorize' && authUrl.searchParams.get('client_id') === 'e2e-github-client' && Boolean(devState),
      'backend sends the developer to GitHub with a signed one-time state');
    const { authorizeUrl: clientUrl } = await api('client', 'POST', '/api/users/me/github/start', {});
    const clientState = new URL(clientUrl).searchParams.get('state')!;
    await api('developer', 'POST', '/api/users/me/github/callback', { code: 'good-code', state: clientState }).then(
      () => { throw new Error('linked with someone else\'s state'); },
      (err: Error) => ok(/400/.test(err.message), "a sign-in started by another account is refused (CSRF protection)")
    );
    await api('developer', 'POST', '/api/users/me/github/callback', { code: 'wrong-code', state: devState }).then(
      () => { throw new Error('linked with a bad code'); },
      (err: Error) => ok(/502/.test(err.message), 'a code GitHub does not accept is refused')
    );
    const { user: linked } = await api('developer', 'POST', '/api/users/me/github/callback', { code: 'good-code', state: devState });
    ok(linked.githubLogin === 'daniel-ortiz' && linked.githubUrl === 'https://github.com/daniel-ortiz' && Boolean(linked.githubVerifiedAt),
      'linked: @daniel-ortiz, read from GitHub (no token stored)');
    await api('client', 'POST', '/api/users/me/github/callback', { code: 'good-code', state: clientState }).then(
      () => { throw new Error('one GitHub account linked to two wallets'); },
      (err: Error) => ok(/409/.test(err.message), 'the same GitHub account cannot be linked to a second wallet')
    );
    const { user: afterEdit } = await api('developer', 'PUT', '/api/users/me', { githubUrl: 'https://github.com/someone-else' });
    ok(afterEdit.githubUrl === 'https://github.com/daniel-ortiz', 'a linked GitHub account cannot be changed by typing another link');
    const devPublic = await api(null, 'GET', `/api/records/${addr.developer}`);
    ok(devPublic.profile.githubLogin === 'daniel-ortiz', 'the public record shows the verified GitHub account');
  } finally {
    await new Promise((r) => fakeGithub.close(r));
  }

  say('Client deletes their profile data; agreements and on-chain record stay (SRS 6.3)');
  const { user: wiped, notificationsDeleted } = await api('client', 'DELETE', '/api/users/me/profile');
  ok(wiped.displayName.startsWith(addr.client.slice(0, 6)) && wiped.bio === '' && wiped.notifications.email === '' && !wiped.notifications.emailEnabled,
    'name, bio, email and email alerts removed');
  ok(notificationsDeleted > 0 && (await inbox('client')).notifications.length === 0, `notification inbox deleted (${notificationsDeleted})`);
  const { project: stillThere } = await api('client', 'GET', `/api/projects/${pid}`);
  const clientPublic = await api(null, 'GET', `/api/records/${addr.client}`);
  ok(stillThere.id === pid && clientPublic.onChain.client.projectsFunded >= 1 && !JSON.stringify(clientPublic).includes('Northwind'),
    'the agreement both sides hold and the on-chain record remain; the old name is gone');

  console.log('\nEND-TO-END STORY PASSED');
}

main().catch((err) => {
  console.error(`\n${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
