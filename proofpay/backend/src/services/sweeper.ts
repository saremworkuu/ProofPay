import { prisma } from './prisma';
import { notifyEvents } from './notifications';
import { applyDisputeTimeout, REVIEWER_TIMEOUT_MS } from './dispute-timeout';

/**
 * Time-based jobs that no user action triggers:
 *   - warn both sides a day before a review window closes (FR-9.1 "window ending")
 *   - apply the 7-day reviewer fallback (FR-7.7)
 *
 * Safe to run repeatedly: each feature is warned once, and the fallback only
 * touches disputes that are still open. Funds never depend on this job, since
 * anyone can call releaseAfterWindow / applyReviewerTimeout on-chain directly.
 */
const WINDOW_WARNING_MS = 24 * 3_600_000;

export async function runSweep(now = new Date()): Promise<{ warned: number; timedOut: number }> {
  let warned = 0;
  let timedOut = 0;

  const ending = await prisma.feature.findMany({
    where: {
      state: 'Passed',
      windowEndingNotifiedAt: null,
      reviewWindowEndsAt: { gt: now, lte: new Date(now.getTime() + WINDOW_WARNING_MS) },
    },
    select: { id: true, projectId: true, title: true, reviewWindowEndsAt: true },
  });
  for (const f of ending) {
    // Claim the feature first so two sweeps never warn twice.
    const claimed = await prisma.feature.updateMany({
      where: { id: f.id, windowEndingNotifiedAt: null },
      data: { windowEndingNotifiedAt: now },
    });
    if (claimed.count === 0) continue;
    await notifyEvents.windowEnding(f.projectId, f.id, f.title, f.reviewWindowEndsAt!);
    warned += 1;
  }

  const overdue = await prisma.dispute.findMany({
    where: { status: 'Open', createdAt: { lte: new Date(now.getTime() - REVIEWER_TIMEOUT_MS) } },
    select: { id: true },
  });
  for (const d of overdue) {
    try {
      await applyDisputeTimeout(d.id);
      timedOut += 1;
    } catch (err) {
      // e.g. the chain clock is a little behind; the next sweep tries again.
      console.warn(`[sweep] reviewer timeout for dispute ${d.id} not applied yet:`, (err as Error).message);
    }
  }

  return { warned, timedOut };
}

export function startSweeper(): void {
  const intervalMs = Number(process.env.SWEEP_INTERVAL_MS ?? 10 * 60_000);
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const { warned, timedOut } = await runSweep();
      if (warned || timedOut) console.log(`[sweep] window warnings: ${warned}, reviewer timeouts: ${timedOut}`);
    } catch (err) {
      console.warn('[sweep] failed:', (err as Error).message);
    } finally {
      running = false;
    }
  };
  setInterval(() => void tick(), intervalMs).unref();
  void tick();
}
