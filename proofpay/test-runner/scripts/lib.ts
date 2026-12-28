import { ethers } from 'ethers';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

/** A check exactly as it was locked at agreement time (FR-2.3, FR-2.6). */
export interface LockedCheck {
  name: string;
  description: string;
  command: string;
}

/** The locked feature spec served by the backend to the runner. */
export interface LockedSpec {
  projectId: string;
  featureId: string;
  title: string;
  description: string;
  checks: LockedCheck[];
  specHash: string;
  repoUrl: string;
  commitHash: string;
}

export interface CheckResult {
  name: string;
  passed: boolean;
  durationMs: number;
  exitCode: number | null;
  timedOut: boolean;
  log: string;
}

export interface TestReport {
  projectId: string;
  featureId: string;
  repoUrl: string;
  /** The commit string exactly as the developer submitted it (this is what gets signed). */
  commitHash: string;
  /** Full 40-char SHA the runner actually checked out. */
  resolvedCommit: string;
  specHash: string;
  overallPassed: boolean;
  totalDurationMs: number;
  checks: CheckResult[];
  runner: { runId: string; runAttempt: string; image: string };
  reportHash: string;
}

/**
 * Must stay byte-for-byte identical to computeFeatureSpecHash in
 * backend/src/services/chain.ts: keccak256 of JSON with keys in this order.
 */
export function computeFeatureSpecHash(input: {
  title: string;
  description: string;
  checks: LockedCheck[];
}): string {
  const normalized = {
    title: input.title,
    description: input.description,
    checks: input.checks.map((c) => ({
      name: c.name,
      description: c.description,
      command: c.command,
    })),
  };
  return ethers.id(JSON.stringify(normalized));
}

/** JSON with object keys sorted recursively, so the same report always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function hashReport(report: Omit<TestReport, 'reportHash'>): string {
  return ethers.id(canonicalJson(report));
}

export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable ${name}.`);
  }
  return value;
}

export function readJson<T>(path: string): T {
  return JSON.parse(fs.readFileSync(path, 'utf8')) as T;
}

export function writeJson(path: string, value: unknown): void {
  fs.writeFileSync(path, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

/** Parses `--key value` pairs from argv. */
export function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        out[key] = 'true';
      } else {
        out[key] = next;
        i++;
      }
    }
  }
  return out;
}

export function apiBase(): string {
  const raw = process.env.BACKEND_URL?.trim() || process.env.PROOFPAY_API_URL?.trim();
  if (!raw) {
    throw new Error('Missing required environment variable BACKEND_URL.');
  }
  return raw.replace(/\/+$/, '');
}

/** True when the module at metaUrl is the script node was asked to run. */
export function isMain(metaUrl: string): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return path.resolve(fileURLToPath(metaUrl)).toLowerCase() === path.resolve(entry).toLowerCase();
}
