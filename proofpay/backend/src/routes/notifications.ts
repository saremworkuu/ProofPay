import { Router } from 'express';
import { prisma } from '../services/prisma';
import { AppError, asyncHandler } from '../middleware/errors';
import { requireAuth } from '../middleware/auth';

export const notificationsRouter = Router();

/** The signed-in user's latest notifications and unread count (FR-9.1). */
notificationsRouter.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = req.auth!.userId;
    const [items, unread] = await Promise.all([
      prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: { id: true, kind: true, title: true, body: true, link: true, projectId: true, readAt: true, emailedAt: true, createdAt: true },
      }),
      prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    // emailed: whether this notification also went out by email (FR-9.2).
    res.json({ notifications: items.map(({ emailedAt, ...n }) => ({ ...n, emailed: emailedAt !== null })), unread });
  })
);

/** Marks the given notifications, or all of them, as read. Only ever the caller's own. */
notificationsRouter.post(
  '/read',
  requireAuth,
  asyncHandler(async (req, res) => {
    const all = req.body?.all === true;
    const ids: unknown = req.body?.ids;
    if (!all && !(Array.isArray(ids) && ids.length > 0 && ids.length <= 100 && ids.every((i) => typeof i === 'string'))) {
      throw new AppError(400, 'Send { all: true } or { ids: [...] } with up to 100 ids.');
    }
    const { count } = await prisma.notification.updateMany({
      where: { userId: req.auth!.userId, readAt: null, ...(all ? {} : { id: { in: ids as string[] } }) },
      data: { readAt: new Date() },
    });
    res.json({ marked: count });
  })
);
