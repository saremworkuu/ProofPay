import { Router } from 'express';
import { prisma } from '../services/prisma';
import { AppError, asyncHandler } from '../middleware/errors';
import { requireAuth } from '../middleware/auth';
import { isReportHash, readStoredReport } from '../services/storage';

export const reportsRouter = Router();

/**
 * The full stored test report for a report hash (SRS 3, FR-4.7). Its keccak256
 * over canonical JSON (without reportHash) equals the hash the contract recorded.
 * Only the project's client, developer, reviewer or an admin may read it.
 */
reportsRouter.get(
  '/:reportHash',
  requireAuth,
  asyncHandler(async (req, res) => {
    const reportHash = req.params.reportHash.toLowerCase();
    if (!isReportHash(reportHash)) throw new AppError(400, 'Invalid report hash.');
    const row = await prisma.testReport.findFirst({
      where: { reportHash },
      select: { reportUri: true, feature: { select: { project: { select: { clientId: true, developerId: true, reviewerId: true } } } } },
    });
    if (!row) throw new AppError(404, 'Report not found.');
    const p = row.feature.project;
    const auth = req.auth!;
    if (auth.role !== 'admin' && ![p.clientId, p.developerId, p.reviewerId].includes(auth.userId)) {
      throw new AppError(403, 'Only the people on this project can read its reports.');
    }
    const report = readStoredReport(reportHash);
    if (!report) throw new AppError(404, 'This server does not hold the report file.', 'REPORT_FILE_MISSING');
    res.json({ reportHash, reportUri: row.reportUri, report });
  })
);
