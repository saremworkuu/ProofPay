/**
 * Step 2 of the ProofPay runner (FR-4.2, FR-4.4).
 *
 * Runs every locked check against the checked-out commit and records
 * pass/fail, exit code, duration and a log tail for each one.
 *
 * Sandbox: by default each command runs in a throwaway Docker container that
 * only sees the target repo (mounted at /work), with no network and capped
 * memory/CPU/PIDs. Dependencies are installed first in a separate container
 * that does have network access. Untrusted code therefore never runs in the
 * same filesystem as the runner scripts or the report it produces.
 *
 * Usage:
 *   tsx scripts/run-checks.ts --spec locked-spec.json --target ./target \
 *       [--out results.json] [--image node:20-bookworm] [--sandbox docker|none]
 *       [--timeout-sec 600] [--install auto|none|"<command>"]
 */
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { CheckResult, LockedSpec, isMain, parseArgs, readJson, writeJson } from './lib';

const LOG_TAIL_BYTES = 8 * 1024;

export interface RunOptions {
  targetDir: string;
  image: string;
  sandbox: 'docker' | 'none';
  timeoutMs: number;
}

interface ExecResult {
  exitCode: number | null;
  timedOut: boolean;
  output: string;
  durationMs: number;
}

export function tail(text: string, maxBytes = LOG_TAIL_BYTES): string {
  const buf = Buffer.from(text, 'utf8');
  if (buf.length <= maxBytes) return text;
  return '…[truncated]…\n' + buf.subarray(buf.length - maxBytes).toString('utf8');
}

function exec(
  command: string,
  opts: RunOptions,
  { network }: { network: boolean }
): Promise<ExecResult> {
  const started = Date.now();
  const containerName = `proofpay-${crypto.randomBytes(6).toString('hex')}`;

  let file: string;
  let args: string[];
  if (opts.sandbox === 'docker') {
    file = 'docker';
    args = [
      'run', '--rm', '--name', containerName,
      '--network', network ? 'bridge' : 'none',
      '--memory', '2g', '--cpus', '2', '--pids-limit', '512',
      '--security-opt', 'no-new-privileges',
      '-e', 'CI=true',
      '-v', `${path.resolve(opts.targetDir)}:/work`,
      '-w', '/work',
      opts.image,
      'sh', '-c', command,
    ];
  } else {
    file = process.platform === 'win32' ? 'cmd.exe' : 'sh';
    args = process.platform === 'win32' ? ['/d', '/s', '/c', `"${command}"`] : ['-c', command];
  }

  return new Promise((resolve) => {
    const child = spawn(file, args, {
      cwd: opts.sandbox === 'none' ? opts.targetDir : undefined,
      // Never hand runner secrets to the code under test.
      env: scrubbedEnv(),
      windowsVerbatimArguments: opts.sandbox === 'none' && process.platform === 'win32',
      // Own process group on POSIX so a timeout can kill the whole tree.
      detached: process.platform !== 'win32',
    });
    let output = '';
    const append = (chunk: Buffer) => {
      output = tail(output + chunk.toString('utf8'), LOG_TAIL_BYTES * 2);
    };
    child.stdout.on('data', append);
    child.stderr.on('data', append);

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      if (opts.sandbox === 'docker') {
        spawn('docker', ['kill', containerName], { stdio: 'ignore' });
      }
      killTree(child.pid);
      // Grandchildren may hold the pipes open; report the timeout now.
      finish(null);
    }, opts.timeoutMs);

    let done = false;
    const finish = (exitCode: number | null, extra = '') => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({
        exitCode: timedOut ? null : exitCode,
        timedOut,
        output: tail(output + extra),
        durationMs: Date.now() - started,
      });
    };
    child.on('error', (err) => finish(null, `\n[runner] failed to start: ${err.message}`));
    child.on('close', (code) => finish(code));
  });
}

function killTree(pid: number | undefined): void {
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      process.kill(-pid, 'SIGKILL');
    }
  } catch {
    // Already gone.
  }
}

function scrubbedEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ['PATH', 'HOME', 'SystemRoot', 'TEMP', 'TMP', 'DOCKER_HOST', 'USERPROFILE']) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  env.CI = 'true';
  return env;
}

export function detectInstallCommand(targetDir: string): string | null {
  const has = (f: string) => fs.existsSync(path.join(targetDir, f));
  if (has('package-lock.json')) return 'npm ci --no-audit --no-fund';
  if (has('package.json')) return 'npm install --no-audit --no-fund';
  if (has('requirements.txt')) return 'pip install -r requirements.txt';
  return null;
}

export async function runChecks(
  spec: Pick<LockedSpec, 'checks'>,
  opts: RunOptions,
  installCommand: string | null
): Promise<{ install: ExecResult | null; results: CheckResult[] }> {
  let install: ExecResult | null = null;
  if (installCommand) {
    console.log(`::group::Install dependencies: ${installCommand}`);
    install = await exec(installCommand, opts, { network: true });
    console.log(install.output);
    console.log('::endgroup::');
  }

  const results: CheckResult[] = [];
  for (const check of spec.checks) {
    if (!check.command.trim()) {
      results.push({
        name: check.name,
        passed: false,
        durationMs: 0,
        exitCode: null,
        timedOut: false,
        log: 'No automated test command was linked to this check at agreement time.',
      });
      continue;
    }

    if (install && install.exitCode !== 0) {
      results.push({
        name: check.name,
        passed: false,
        durationMs: 0,
        exitCode: null,
        timedOut: false,
        log: `Not run: dependency install failed.\n${install.output}`,
      });
      continue;
    }

    console.log(`::group::Check "${check.name}": ${check.command}`);
    const r = await exec(check.command, opts, { network: false });
    console.log(r.output);
    console.log('::endgroup::');
    const passed = r.exitCode === 0 && !r.timedOut;
    console.log(`${passed ? 'PASS' : 'FAIL'} ${check.name} (${r.durationMs} ms)`);
    results.push({
      name: check.name,
      passed,
      durationMs: r.durationMs,
      exitCode: r.exitCode,
      timedOut: r.timedOut,
      log: r.timedOut ? `${r.output}\n[runner] timed out after ${opts.timeoutMs} ms` : r.output,
    });
  }
  return { install, results };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const spec = readJson<LockedSpec>(args.spec ?? 'locked-spec.json');
  const targetDir = args.target ?? 'target';
  if (!fs.existsSync(targetDir)) throw new Error(`Target directory ${targetDir} does not exist.`);

  const sandbox = (args.sandbox ?? process.env.PROOFPAY_SANDBOX ?? 'docker') as RunOptions['sandbox'];
  if (sandbox !== 'docker' && sandbox !== 'none') throw new Error(`Unknown sandbox ${sandbox}.`);

  const opts: RunOptions = {
    targetDir,
    sandbox,
    image: args.image ?? 'node:20-bookworm',
    timeoutMs: Number(args['timeout-sec'] ?? 600) * 1000,
  };
  const installArg = args.install ?? 'auto';
  const installCommand =
    installArg === 'auto' ? detectInstallCommand(targetDir) : installArg === 'none' ? null : installArg;

  const { results } = await runChecks(spec, opts, installCommand);
  writeJson(args.out ?? 'results.json', { image: opts.image, results });
  const passed = results.filter((r) => r.passed).length;
  console.log(`${passed}/${results.length} checks passed.`);
}

if (isMain(import.meta.url)) {
  main().catch((err) => {
    console.error(`::error::${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
