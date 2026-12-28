/**
 * One command for the full end-to-end run (SRS 11, phase 5):
 * local chain -> deploy -> Postgres (PGlite) -> migrate -> backend -> story.
 * Everything is local and valueless; every process is stopped at the end.
 *
 *   npm run e2e            (from proofpay/e2e, after `npm install` in each package)
 *   npm run e2e -- --keep  leave the stack running afterwards for the web app
 */
import { spawn, spawnSync, type ChildProcess } from 'child_process';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const KEEP = process.argv.includes('--keep');
const NPX = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const TSX_CLI = path.join(HERE, 'node_modules/tsx/dist/cli.mjs');

const CHAIN = { rpc: 'http://127.0.0.1:8545', id: '31337' };
const DB_URL = 'postgresql://postgres:postgres@127.0.0.1:5433/postgres?connection_limit=1&sslmode=disable';
// Hardhat account #0 deploys, owns the contract and is the attester + admin (local only).
const DEPLOYER = { address: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266', key: '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' };
const REVIEWER = '0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65';
const RUNNER_SECRET = 'e2e-runner-secret';

const children: ChildProcess[] = [];

function start(name: string, cmd: string, args: string[], cwd: string, ready: RegExp, env: NodeJS.ProcessEnv = {}) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, shell: cmd === NPX && process.platform === 'win32' });
    children.push(child);
    let log = '';
    const onData = (b: Buffer) => {
      log += b.toString();
      if (ready.test(log)) resolve();
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.on('exit', (code) => reject(new Error(`${name} exited (${code}) before it was ready:\n${log.slice(-2000)}`)));
    setTimeout(() => reject(new Error(`${name} did not start within 90 s:\n${log.slice(-2000)}`)), 90_000);
  }).then(() => console.log(`✓ ${name}`));
}

function run(name: string, cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = {}): string {
  const r = spawnSync(cmd, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', shell: cmd === NPX && process.platform === 'win32' });
  if (r.status !== 0) throw new Error(`${name} failed:\n${r.stdout}\n${r.stderr}`);
  console.log(`✓ ${name}`);
  return r.stdout;
}

function stopAll() {
  for (const c of children) {
    if (c.pid && c.exitCode === null) {
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
      else c.kill('SIGTERM');
    }
  }
}

async function main() {
  await start('local chain (hardhat node :8545)', NPX, ['hardhat', 'node', '--port', '8545'], path.join(ROOT, 'contracts'), /Started HTTP/);
  const deployed = run('deploy token + escrow', NPX, ['hardhat', 'run', 'scripts/deploy.ts', '--network', 'localhost'], path.join(ROOT, 'contracts'), { REVIEWERS: REVIEWER });
  const escrow = deployed.match(/ProofPayEscrow deployed to: (0x[0-9a-fA-F]{40})/)?.[1];
  const token = deployed.match(/Test token \(tUSDC\) deployed to: (0x[0-9a-fA-F]{40})/)?.[1];
  if (!escrow || !token) throw new Error(`Could not read deployed addresses:\n${deployed}`);

  await start('Postgres via PGlite (:5433)', process.execPath, [TSX_CLI, 'db.ts', '--port', '5433'], HERE, /listening/);
  run('database migration', NPX, ['prisma', 'migrate', 'deploy'], path.join(ROOT, 'backend'), { DATABASE_URL: DB_URL });

  const backendEnv = {
    PORT: '4000',
    NODE_ENV: 'development',
    CORS_ORIGIN: 'http://localhost:3000',
    DATABASE_URL: DB_URL,
    JWT_SECRET: 'e2e-local-jwt-secret-not-for-production',
    CHAIN_ID: CHAIN.id,
    RPC_URL: CHAIN.rpc,
    ESCROW_CONTRACT_ADDRESS: escrow,
    ATTESTER_PRIVATE_KEY: DEPLOYER.key,
    TEST_RUNNER_SECRET: RUNNER_SECRET,
    ADMIN_WALLETS: DEPLOYER.address,
    // Notification emails are printed instead of sent; the story checks the emailed flag (FR-9.2).
    EMAIL_PROVIDER: 'console',
    APP_URL: 'http://localhost:3000',
    // Full test reports are stored here, outside the repository (SRS 3).
    REPORT_STORAGE: 'local',
    REPORT_STORAGE_DIR: path.join(os.tmpdir(), 'proofpay-e2e-reports'),
    // GitHub sign-in (FR-1.5) against a stand-in GitHub that story.ts runs on this port.
    GITHUB_OAUTH_CLIENT_ID: 'e2e-github-client',
    GITHUB_OAUTH_CLIENT_SECRET: 'e2e-github-secret',
    GITHUB_OAUTH_REDIRECT_URL: 'http://localhost:3000/profile/github',
    GITHUB_OAUTH_BASE: 'http://127.0.0.1:4556',
    GITHUB_API_BASE: 'http://127.0.0.1:4556',
  };
  await start('backend (:4000)', process.execPath, [path.join(ROOT, 'backend/node_modules/tsx/dist/cli.mjs'), 'src/server.ts'], path.join(ROOT, 'backend'), /listening/, backendEnv);

  console.log('\n— Story —');
  const story = spawnSync(process.execPath, [TSX_CLI, 'story.ts'], {
    cwd: HERE,
    stdio: 'inherit',
    env: { ...process.env, API_URL: 'http://127.0.0.1:4000', RPC_URL: CHAIN.rpc, ESCROW_CONTRACT_ADDRESS: escrow, TOKEN_ADDRESS: token, TEST_RUNNER_SECRET: RUNNER_SECRET },
  });
  if (story.status !== 0) throw new Error('Story failed (see above).');

  if (KEEP) {
    console.log(`\nStack left running. Web app: put this in proofpay/frontend/.env.local and run \`npm run dev\` there:
  NEXT_PUBLIC_DATA_MODE=backend
  NEXT_PUBLIC_API_URL=http://127.0.0.1:4000
  NEXT_PUBLIC_CHAIN_ID=${CHAIN.id}
  NEXT_PUBLIC_ESCROW_CONTRACT_ADDRESS=${escrow}
  NEXT_PUBLIC_TOKEN_ADDRESS=${token}
Add network ${CHAIN.rpc} (chain ${CHAIN.id}) to MetaMask and import Hardhat test keys. Press Ctrl+C to stop.`);
    await new Promise<void>((resolve) => process.on('SIGINT', () => resolve()));
  }
}

main()
  .then(() => {
    stopAll();
    process.exit(0);
  })
  .catch((err) => {
    console.error(`\n✗ ${err instanceof Error ? err.message : String(err)}`);
    stopAll();
    process.exit(1);
  });
