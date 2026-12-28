import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { ethers } from 'ethers';

/**
 * Test report storage (SRS 3: "IPFS or object storage").
 *
 * Every report is stored whole, under its own hash. The attester signs that
 * hash and the contract records it, so anyone holding the report can check it
 * is exactly the one that was signed (SRS 5.6 rule 4).
 *
 * When `PINATA_JWT` is set (and `REPORT_STORAGE` is not `local`), reports are
 * pinned to IPFS through Pinata; otherwise they are stored on local disk.
 * A local copy is always kept so the API can serve reports without a gateway.
 */

/**
 * Must stay identical to canonicalJson in test-runner/scripts/lib.ts: JSON with
 * object keys sorted recursively and undefined values left out.
 */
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

/** keccak256 of the canonical report without its own reportHash field. */
export function hashReport(report: Record<string, unknown>): string {
  const { reportHash: _ignored, ...body } = report;
  return ethers.id(canonicalJson(body));
}

const HASH_RE = /^0x[0-9a-f]{64}$/;

export function isReportHash(value: unknown): value is string {
  return typeof value === 'string' && HASH_RE.test(value);
}

function storageDir(): string {
  return path.resolve(process.env.REPORT_STORAGE_DIR?.trim() || path.join(process.cwd(), 'data', 'reports'));
}

function localPath(reportHash: string): string {
  if (!isReportHash(reportHash)) throw new Error('Invalid report hash.');
  return path.join(storageDir(), `${reportHash}.json`);
}

async function pinToIpfs(name: string, report: Record<string, unknown>): Promise<string> {
  const jwt = process.env.PINATA_JWT?.trim();
  if (!jwt) throw new Error('Pinata upload needs PINATA_JWT.');
  const res = await fetch('https://api.pinata.cloud/pinning/pinJSONToIPFS', {
    method: 'POST',
    headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ pinataContent: report, pinataMetadata: { name } }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Pinata responded ${res.status}.`);
  const body = (await res.json()) as { IpfsHash?: string };
  if (!body.IpfsHash) throw new Error('Pinata did not return a CID.');
  return `ipfs://${body.IpfsHash}`;
}

/**
 * Stores the report and returns where it lives. Storing the same report twice
 * is harmless (same hash, same file).
 */
export async function storeReport(reportHash: string, report: Record<string, unknown>): Promise<string> {
  const file = localPath(reportHash);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(report, null, 2) + '\n', 'utf8');
  const mode = process.env.REPORT_STORAGE?.trim().toLowerCase();
  if (process.env.PINATA_JWT?.trim() && mode !== 'local') {
    return pinToIpfs(`proofpay-report-${reportHash}`, report);
  }
  return `local:${reportHash}`;
}

/** The stored report, or null if this server does not hold it. */
export function readStoredReport(reportHash: string): Record<string, unknown> | null {
  if (!isReportHash(reportHash)) return null;
  try {
    return JSON.parse(fs.readFileSync(localPath(reportHash), 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Stores a generic test report artifact by reportId.
 * Uploads to Pinata IPFS when `PINATA_JWT` is set, otherwise writes to local disk.
 */
export async function saveReportArtifact(
  reportId: string,
  payload: Record<string, unknown>
): Promise<string> {
  const safeId = reportId.replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!safeId || safeId === '.' || safeId === '..') {
    throw new Error('Invalid reportId for artifact storage.');
  }
  if (process.env.PINATA_JWT?.trim()) {
    return pinToIpfs(`report-${safeId}.json`, payload);
  }
  const baseDir = process.env.REPORT_STORAGE_DIR?.trim()
    ? path.resolve(process.env.REPORT_STORAGE_DIR.trim())
    : path.resolve(process.cwd(), 'storage');
  const relativePath = `reports/${safeId}.json`;
  const fullPath = path.join(baseDir, 'reports', `${safeId}.json`);
  await fsp.mkdir(path.dirname(fullPath), { recursive: true });
  await fsp.writeFile(fullPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  return relativePath;
}
