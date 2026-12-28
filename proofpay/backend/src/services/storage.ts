import fs from 'fs/promises';
import path from 'path';

const PINATA_PIN_JSON_URL = 'https://api.pinata.cloud/pinning/pinJSONToIPFS';

function sanitizeReportId(reportId: string): string {
  const safe = reportId.replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!safe || safe === '.' || safe === '..') {
    throw new Error('Invalid reportId for artifact storage.');
  }
  return safe;
}

/**
 * Stores a test report artifact.
 * Uploads to Pinata IPFS when `PINATA_JWT` is set, otherwise writes to local disk.
 */
export async function saveReportArtifact(
  reportId: string,
  payload: Record<string, unknown>
): Promise<string> {
  const safeId = sanitizeReportId(reportId);
  const pinataJwt = process.env.PINATA_JWT?.trim();

  if (pinataJwt) {
    const res = await fetch(PINATA_PIN_JSON_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${pinataJwt}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        pinataMetadata: { name: `report-${safeId}.json` },
        pinataContent: payload,
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      IpfsHash?: string;
      error?: string | { reason?: string; details?: string };
    };

    if (!res.ok || !data.IpfsHash) {
      const detail =
        typeof data.error === 'string'
          ? data.error
          : data.error?.details ?? data.error?.reason ?? `HTTP ${res.status}`;
      throw new Error(`Pinata upload failed: ${detail}`);
    }

    return `ipfs://${data.IpfsHash}`;
  }

  const baseDir = process.env.REPORT_STORAGE_DIR?.trim()
    ? path.resolve(process.env.REPORT_STORAGE_DIR.trim())
    : path.resolve(process.cwd(), 'storage');
  const relativePath = `reports/${safeId}.json`;
  const fullPath = path.join(baseDir, 'reports', `${safeId}.json`);

  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');

  return relativePath;
}
