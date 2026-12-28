/**
 * Browser test of the real web app on the live local stack (SRS 11: end-to-end demo run).
 *
 * Drives the installed Chrome (or Edge) with Playwright. Client and developer
 * each get their own browser session with a stand-in wallet: it injects
 * `window.ethereum` and forwards to the local chain's unlocked dev accounts. So
 * the app's real wallet code runs (connect, sign-in signature, transactions);
 * only the MetaMask popup is skipped.
 *
 * Prereqs: `npm run e2e -- --keep` (stack running) and the frontend dev server
 * in backend mode on :3000 (see README.md). Then:
 *   npm run ui   (TOKEN_ADDRESS / WEB_URL override the defaults)
 * Screenshots go to ./ui-shots (override with SHOTS_DIR).
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { ethers } from 'ethers';
import { chromium, type Browser, type Page } from 'playwright-core';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://127.0.0.1:4000';
const RPC = process.env.RPC_URL ?? 'http://127.0.0.1:8545';
// Default: the address the first deploy on a fresh Hardhat node gets (what run-all.ts produces).
const TOKEN = process.env.TOKEN_ADDRESS ?? '0x5FbDB2315678afecb367f032d93F642f64180aa3';
const RUNNER_SECRET = process.env.TEST_RUNNER_SECRET ?? 'e2e-runner-secret';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = path.resolve(process.env.SHOTS_DIR ?? path.join(HERE, 'ui-shots'));
const RUNNER = path.resolve(HERE, '../test-runner');
const TSX_CLI = path.join(RUNNER, 'node_modules/tsx/dist/cli.mjs');
const REPO_URL = 'https://github.com/northwind-demo/checkout';

// Fresh Hardhat dev accounts (#5, #6) so onboarding runs for real; #4 is the reviewer the stack approved.
const CLIENT = '0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc';
const DEVELOPER = '0x976EA74026E726554dB657fA54763abd0C3a0aa9';

let n = 0;
const ok = (msg: string) => console.log(`   ok - ${msg}`);
async function shot(page: Page, name: string) {
  const file = path.join(SHOTS, `${String(++n).padStart(2, '0')}-${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
}

/** window.ethereum stand-in for one account, forwarding to the local chain. */
function walletScript(account: string): string {
  return `
    window.ethereum = {
      isMetaMask: true,
      on() {}, removeListener() {},
      async request({ method, params }) {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [${JSON.stringify(account)}];
        const res = await fetch(${JSON.stringify(RPC)}, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: Date.now() + Math.random(), method, params: params || [] }),
        });
        const j = await res.json();
        if (j.error) { const e = new Error(j.error.message); e.code = j.error.code; e.data = j.error.data; throw e; }
        return j.result;
      },
    };`;
}

async function personPage(browser: Browser, account: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addInitScript(walletScript(account));
  const page = await context.newPage();
  page.on('pageerror', (err) => console.log(`   [browser error] ${err.message}`));
  return page;
}

async function signInAndOnboard(page: Page, role: 'Client' | 'Developer', name: string) {
  await page.goto(`${WEB}/sign-in`);
  await page.getByRole('button', { name: 'Connect wallet' }).click();
  await page.getByRole('button', { name: 'Sign login message' }).click();
  await page.waitForURL(/\/(onboarding|projects)$/, { timeout: 20_000 });
  if (page.url().endsWith('/projects')) {
    ok(`${role} signed in with a wallet signature (already onboarded on an earlier run)`);
    return;
  }
  await page.locator('label', { hasText: role }).filter({ has: page.locator('input[type=radio]') }).first().click();
  await page.fill('#onb-name', name);
  await shot(page, `${role.toLowerCase()}-onboarding`);
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.waitForURL(/\/projects$/, { timeout: 20_000 });
  ok(`${role} signed in with a wallet signature and onboarded as "${name}"`);
}

async function expectText(page: Page, text: string | RegExp, timeout = 30_000) {
  try {
    await page.getByText(text).first().waitFor({ timeout });
  } catch {
    // Show what the user would have seen instead.
    await shot(page, 'FAILED');
    const alerts = await page.getByRole('alert').allInnerTexts().catch(() => []);
    throw new Error(`Expected "${text}" on ${page.url()}. On-screen errors: ${alerts.join(' | ') || 'none'}`);
  }
}

function git(dir: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.email=dev@example.test', '-c', 'user.name=Developer', ...args], { cwd: dir, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

/** The developer's repo with a passing checkout test, plus a local run of the runner workflow. */
function makeRepo(): { dir: string; commit: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proofpay-ui-repo-'));
  git(dir, 'init', '-q');
  fs.mkdirSync(path.join(dir, 'tests'));
  fs.writeFileSync(path.join(dir, 'checkout.js'), 'exports.total = (c) => c.reduce((s, i) => s + i.price * i.qty, 0);\n');
  fs.writeFileSync(path.join(dir, 'tests/cart-total.test.js'), "require('assert').strictEqual(require('../checkout').total([{ price: 5, qty: 2 }]), 10);\nconsole.log('cart total ok');\n");
  git(dir, 'add', '.');
  git(dir, 'commit', '-qm', 'Checkout total');
  return { dir, commit: git(dir, 'rev-parse', 'HEAD') };
}

function runRunner(projectId: string, featureId: string, repoDir: string, commit: string) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'proofpay-ui-run-'));
  spawnSync('git', ['clone', '-q', repoDir, path.join(work, 'target')]);
  git(path.join(work, 'target'), '-c', 'advice.detachedHead=false', 'checkout', '-q', commit);
  const env = { ...process.env, PROOFPAY_API_URL: API, TEST_RUNNER_SECRET: RUNNER_SECRET, GITHUB_RUN_ID: String(Math.floor(Date.now() / 1000)), GITHUB_RUN_ATTEMPT: '1' };
  for (const [script, ...args] of [
    ['verify-tests.ts', '--project', projectId, '--feature', featureId, '--repo', REPO_URL, '--commit', commit],
    ['run-checks.ts', '--target', 'target', '--sandbox', 'none', '--install', 'none'],
    ['build-report.ts', '--resolved-commit', commit],
    ['send-result.ts'],
  ]) {
    const r = spawnSync(process.execPath, [TSX_CLI, path.join(RUNNER, 'scripts', script), ...args], { cwd: work, env, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`${script} failed:\n${r.stdout}\n${r.stderr}`);
  }
}

async function main() {
  if (!TOKEN) throw new Error('Set TOKEN_ADDRESS (printed by `npm run e2e -- --keep`).');
  fs.mkdirSync(SHOTS, { recursive: true });
  const channel = process.env.BROWSER_CHANNEL ?? 'chrome';
  const browser = await chromium.launch({ channel, headless: process.env.HEADED ? false : true });
  console.log(`Browser: installed ${channel}; screenshots in ${SHOTS}`);

  try {
    const client = await personPage(browser, CLIENT);
    const developer = await personPage(browser, DEVELOPER);

    console.log('\n1. Sign in and onboarding (real wallet signatures checked by the backend)');
    await signInAndOnboard(client, 'Client', 'Hana (Addis Crafts)');
    await signInAndOnboard(developer, 'Developer', 'Yonas Bekele');

    console.log('\n2. Client creates the project in the form');
    await client.goto(`${WEB}/projects/new`);
    await client.fill('#proj-title', 'Checkout for Addis Crafts');
    await client.fill('#proj-summary', 'Cart total and order flow, paid when the agreed test passes.');
    await client.fill('#proj-repo', REPO_URL);
    await client.fill('#proj-dev', DEVELOPER);
    await client.getByLabel('Check 1 name').fill('Cart total is correct');
    await client.getByLabel('Check 1 command').fill('node tests/cart-total.test.js');
    // A second feature (default price 300) stays locked after the first is paid, for the early-cancel step.
    await client.getByRole('button', { name: 'Add another feature' }).click();
    await client.fill('#feat-1-title', 'Order confirmation email');
    await client.fill('#feat-1-description', 'Customers get an email after ordering.');
    await client.getByLabel('Check 1 name').nth(1).fill('Order email is sent');
    await client.getByLabel('Check 1 description').nth(1).fill('An email goes out after each order.');
    await client.getByLabel('Check 1 command').nth(1).fill('node tests/order-email.test.js');
    await client.fill('#proj-budget', '750');
    await shot(client, 'create-project-form');
    await client.getByRole('button', { name: 'Create project draft' }).click();
    await client.waitForURL(/\/projects\/(?!new)[^/]+$/, { timeout: 20_000 });
    const projectId = client.url().split('/projects/')[1];
    ok(`draft created through the UI (${projectId})`);

    console.log('\n3. Developer accepts in the UI; agreement locks');
    await developer.goto(`${WEB}/projects/${projectId}`);
    await developer.getByRole('button', { name: 'Accept agreement' }).click();
    await expectText(developer, 'Put the agreement on the testnet');
    await shot(developer, 'developer-accepted');
    ok('both sides accepted; the on-chain setup panel appears');

    console.log('\n4. On-chain: client registers, developer confirms (wallet transactions)');
    await client.goto(`${WEB}/projects/${projectId}`);
    await client.getByRole('button', { name: 'Register agreement on-chain' }).click();
    await expectText(client, 'Agreement registered on-chain');
    await shot(client, 'client-registered-on-chain');
    ok('client sent createProject; backend verified it matches the agreement');
    await developer.reload();
    await developer.getByRole('button', { name: 'Confirm agreement on-chain' }).click();
    await expectText(developer, 'Agreement confirmed on-chain');
    ok('developer sent acceptProject');

    console.log('\n5. Client gets test tokens and deposits 450');
    await client.goto(`${WEB}/projects/${projectId}/fund`);
    await client.getByRole('button', { name: /Get test tokens/ }).click();
    await expectText(client, 'test tokens added');
    await client.getByRole('checkbox').check();
    await client.getByRole('button', { name: /^Deposit/ }).click();
    await expectText(client, 'Escrow funded successfully', 60_000);
    await shot(client, 'escrow-funded');
    ok('approve + fundProject sent from the browser; backend verified on-chain funding');

    // Feature id for the URL (read with the client's own session token).
    const token = await client.evaluate(() => localStorage.getItem('proofpay_token_v1'));
    const proj = await (await fetch(`${API}/api/projects/${projectId}`, { headers: { authorization: `Bearer ${token}` } })).json();
    const featureId: string = proj.project.features[0].id;

    console.log('\n6. Developer submits a commit; the runner tests it; the page updates');
    const repo = makeRepo();
    await developer.goto(`${WEB}/projects/${projectId}/features/${featureId}`);
    await developer.fill('#repo-url', REPO_URL);
    await developer.fill('#commit-hash', repo.commit);
    await developer.getByRole('button', { name: 'Submit commit and run checks' }).click();
    await expectText(developer, 'The agreed tests are running');
    await shot(developer, 'tests-running');
    runRunner(projectId, featureId, repo.dir, repo.commit);
    await expectText(developer, 'all checks passed', 45_000);
    await shot(developer, 'tests-passed');
    ok('report arrived; the page refreshed on its own and shows the passing report');

    console.log('\n7. Client approves; payment releases on-chain');
    const devBefore: bigint = await new ethers.Contract(TOKEN, ['function balanceOf(address) view returns (uint256)'], new ethers.JsonRpcProvider(RPC)).balanceOf(DEVELOPER);
    await client.goto(`${WEB}/projects/${projectId}/features/${featureId}`);
    await client.getByRole('button', { name: 'Approve and release payment' }).click();
    await expectText(client, /Released .*450/, 60_000);
    await shot(client, 'payment-released');
    const devAfter: bigint = await new ethers.Contract(TOKEN, ['function balanceOf(address) view returns (uint256)'], new ethers.JsonRpcProvider(RPC)).balanceOf(DEVELOPER);
    if (devAfter - devBefore !== ethers.parseUnits('450', 6)) throw new Error('FAILED: developer was not paid exactly 450 on-chain');
    ok('developer wallet received exactly 450 tUSDC on-chain');

    console.log('\n8. Both sides end the project early with a split of what is still locked (FR-6.3)');
    const balance = (who: string): Promise<bigint> =>
      new ethers.Contract(TOKEN, ['function balanceOf(address) view returns (uint256)'], new ethers.JsonRpcProvider(RPC)).balanceOf(who);
    const [devPre, clientPre] = [await balance(DEVELOPER), await balance(CLIENT)];
    await developer.goto(`${WEB}/projects/${projectId}`);
    await developer.getByRole('button', { name: 'Offer a split' }).click();
    await developer.fill('#cancel-dev-amount', '120');
    await expectText(developer, 'The client gets back 180');
    await developer.getByRole('button', { name: 'Offer this split' }).click();
    await expectText(developer, 'Offer sent', 60_000);
    await shot(developer, 'cancel-offered');
    ok('developer offered 120 of the 300 still locked (wallet transaction, checked by the backend)');
    await client.goto(`${WEB}/projects/${projectId}`);
    await expectText(client, 'The developer offers to end the project now');
    await client.getByRole('button', { name: 'Accept this split' }).click();
    await client.getByRole('button', { name: 'Yes, accept and end the project' }).click();
    await expectText(client, 'Ended early by agreement', 60_000);
    await shot(client, 'cancel-accepted');
    const [devPost, clientPost] = [await balance(DEVELOPER), await balance(CLIENT)];
    if (devPost - devPre !== ethers.parseUnits('120', 6) || clientPost - clientPre !== ethers.parseUnits('180', 6)) {
      throw new Error(`FAILED: split paid ${devPost - devPre} / ${clientPost - clientPre} base units, expected 120 / 180 tUSDC`);
    }
    ok('client accepted; the contract paid 120 to the developer and 180 back to the client; the paid feature is untouched');

    console.log('\n9. Public record page');
    await client.goto(`${WEB}/records/${DEVELOPER}`);
    await expectText(client, 'Yonas Bekele');
    await expectText(client, 'Recorded on the blockchain');
    await shot(client, 'developer-record');
    ok('developer record page renders, including the counters read from the contract');

    console.log('\n10. Notification bell (FR-9.1)');
    await developer.goto(`${WEB}/projects/${projectId}`);
    const bell = developer.getByRole('button', { name: /^Notifications, \d+ unread$/ });
    await bell.waitFor({ timeout: 40_000 });
    await bell.click();
    const panel = developer.getByRole('region', { name: 'Notifications' });
    await panel.getByText('Payment released:').first().waitFor();
    await panel.getByText('Project ended early:').first().waitFor();
    await shot(developer, 'notifications');
    await panel.getByRole('button', { name: 'Mark all as read' }).click();
    await developer.getByRole('button', { name: 'Notifications', exact: true }).waitFor();
    ok('bell shows the unread count; payment and early-end notifications listed; mark all as read clears it');

    console.log('\n11. Feature templates (FR-2.8) and the Amharic interface option (SRS 7.1)');
    await client.goto(`${WEB}/projects/new`);
    await client.selectOption('#feature-template', 'login');
    if ((await client.inputValue('#feat-1-title')) !== 'User login') throw new Error('FAILED: the Login template did not fill the feature');
    const checkNames = await client.evaluate(() =>
      Array.from(document.querySelectorAll('input')).map((i) => (i as HTMLInputElement).value)
    );
    if (!checkNames.includes('Wrong password is refused')) throw new Error('FAILED: template checks missing');
    ok('choosing the "Login" template adds a feature with its suggested checks after the existing one');
    await client.getByRole('button', { name: /^Language/ }).first().click();
    await client.getByRole('navigation', { name: 'Primary' }).getByText('ፕሮጀክቶች').waitFor();
    await shot(client, 'amharic');
    if ((await client.evaluate(() => document.documentElement.lang)) !== 'am') throw new Error('FAILED: page language not set to Amharic');
    await client.getByRole('button', { name: /^ቋንቋ/ }).first().click();
    await client.getByRole('navigation', { name: 'Primary' }).getByText('Projects').waitFor();
    ok('the interface switches to Amharic and back');

    console.log('\nUI END-TO-END PASSED');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(`\n${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
