import type { NotificationKind } from '@prisma/client';
import { prisma } from './prisma';
import { sendNotificationEmail } from './email';

/**
 * Notifications (SRS FR-9.1, FR-9.2). Every event is stored as an in-app
 * notification for each recipient. It is also emailed when the recipient turned
 * email on, gave an address, and did not switch that kind of event off.
 *
 * Notifying never fails the request that caused it: errors are logged only.
 * The in-app rows are written before the request returns; emails are sent in
 * the background so a slow email provider never holds a request up.
 * Texts carry no more than the people involved can already see in the app.
 */

type EmailToggle = 'onSubmission' | 'onTestResult' | 'onReviewWindowEnding' | 'onDisputeOpened' | 'onPaymentReleased';

// Which profile switch controls email for each kind; null means "email on" alone decides.
const EMAIL_TOGGLE: Record<NotificationKind, EmailToggle | null> = {
  Invitation: null,
  Agreement: null,
  Funding: null,
  Submission: 'onSubmission',
  TestResult: 'onTestResult',
  WindowEnding: 'onReviewWindowEnding',
  Dispute: 'onDisputeOpened',
  Decision: 'onDisputeOpened',
  Payment: 'onPaymentReleased',
  Refund: 'onPaymentReleased',
  EarlyCancel: null,
  Extension: null,
};

export interface NotifyInput {
  kind: NotificationKind;
  userIds: Array<string | null | undefined>;
  title: string;
  body: string;
  /** App path the notification opens, e.g. /projects/abc. */
  link: string;
  projectId?: string;
  /** The person who caused the event; they are not notified about their own action. */
  actorId?: string;
}

function appUrl(path: string): string {
  const base = (process.env.APP_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
  return `${base}${path}`;
}

export async function notify(input: NotifyInput): Promise<void> {
  try {
    const ids = [...new Set(input.userIds.filter((id): id is string => Boolean(id)))].filter(
      (id) => id !== input.actorId
    );
    if (ids.length === 0) return;

    const users = await prisma.user.findMany({ where: { id: { in: ids } } });
    for (const user of users) {
      const row = await prisma.notification.create({
        data: {
          userId: user.id,
          kind: input.kind,
          title: input.title,
          body: input.body,
          link: input.link,
          projectId: input.projectId ?? null,
        },
      });

      const toggle = EMAIL_TOGGLE[input.kind];
      const wantsEmail = user.emailEnabled && Boolean(user.notifyEmail) && (toggle === null || user[toggle]);
      if (!wantsEmail) continue;
      void sendNotificationEmail({
        to: user.notifyEmail!,
        subject: `ProofPay: ${input.title}`,
        body: `${input.body}\n\nOpen in ProofPay: ${appUrl(input.link)}\n\nYou can turn these emails off on your profile page.`,
      })
        .then(({ sent }) =>
          sent ? prisma.notification.update({ where: { id: row.id }, data: { emailedAt: new Date() } }) : null
        )
        .catch((err) => console.warn(`[notify] email to user ${user.id} failed:`, (err as Error).message));
    }
  } catch (err) {
    console.warn(`[notify] ${input.kind} notification failed:`, (err as Error).message);
  }
}

// ---------------------------------------------------------------------------
// Event helpers: one per SRS FR-9.1 event, so routes stay short.
// ---------------------------------------------------------------------------

async function loadProject(projectId: string) {
  return prisma.project.findUnique({
    where: { id: projectId },
    select: {
      id: true,
      title: true,
      tokenSymbol: true,
      clientId: true,
      developerId: true,
      reviewerId: true,
      client: { select: { displayName: true } },
      developer: { select: { displayName: true } },
    },
  });
}

const amount = (value: { toString(): string }, symbol: string) => `${value.toString()} ${symbol}`;
const projectLink = (id: string) => `/projects/${id}`;
const featureLink = (projectId: string, featureId: string) => `/projects/${projectId}/features/${featureId}`;

const events = {
  async invited(projectId: string) {
    const p = await loadProject(projectId);
    if (!p) return;
    await notify({
      kind: 'Invitation',
      userIds: [p.developerId],
      title: `New project invitation: ${p.title}`,
      body: `${p.client.displayName} invited you to "${p.title}". Review the features, prices and agreed checks, then accept, ask for changes or decline.`,
      link: projectLink(p.id),
      projectId: p.id,
    });
    await notify({
      kind: 'Invitation',
      userIds: [p.reviewerId],
      title: `Proposed as reviewer: ${p.title}`,
      body: `You were proposed as the reviewer for "${p.title}". You will only be asked to act if a dispute is opened.`,
      link: projectLink(p.id),
      projectId: p.id,
    });
  },

  async changesRequested(projectId: string, actorId: string) {
    const p = await loadProject(projectId);
    if (!p) return;
    await notify({
      kind: 'Agreement',
      userIds: [p.clientId, p.developerId],
      actorId,
      title: `Changes requested: ${p.title}`,
      body: `The other side asked for changes to "${p.title}" before accepting. Open the project to read the note.`,
      link: projectLink(p.id),
      projectId: p.id,
    });
  },

  async declined(projectId: string, actorId: string) {
    const p = await loadProject(projectId);
    if (!p) return;
    await notify({
      kind: 'Agreement',
      userIds: [p.clientId, p.developerId],
      actorId,
      title: `Declined: ${p.title}`,
      body: `The proposal "${p.title}" was declined and is now cancelled. No money was deposited.`,
      link: projectLink(p.id),
      projectId: p.id,
    });
  },

  async agreed(projectId: string, actorId: string) {
    const p = await loadProject(projectId);
    if (!p) return;
    await notify({
      kind: 'Agreement',
      userIds: [p.clientId],
      actorId,
      title: `Agreement locked: ${p.title}`,
      body: `${p.developer.displayName} accepted "${p.title}". The terms are locked. Next, put the agreement on-chain and deposit the full budget.`,
      link: projectLink(p.id),
      projectId: p.id,
    });
  },

  async funded(projectId: string) {
    const p = await loadProject(projectId);
    if (!p) return;
    await notify({
      kind: 'Funding',
      userIds: [p.developerId],
      title: `Escrow funded: ${p.title}`,
      body: `The full budget for "${p.title}" is locked in the contract. Work can start.`,
      link: projectLink(p.id),
      projectId: p.id,
    });
  },

  async submitted(projectId: string, featureId: string, featureTitle: string) {
    const p = await loadProject(projectId);
    if (!p) return;
    await notify({
      kind: 'Submission',
      userIds: [p.clientId],
      title: `Submitted for testing: ${featureTitle}`,
      body: `${p.developer.displayName} submitted a commit for "${featureTitle}". The agreed checks are running; you will be told the result.`,
      link: featureLink(p.id, featureId),
      projectId: p.id,
    });
  },

  async testResult(projectId: string, featureId: string, featureTitle: string, passed: boolean, windowEndsAt: Date | null) {
    const p = await loadProject(projectId);
    if (!p) return;
    const until = windowEndsAt ? windowEndsAt.toUTCString() : '';
    await notify({
      kind: 'TestResult',
      userIds: [p.clientId, p.developerId],
      title: passed ? `All checks passed: ${featureTitle}` : `A check failed: ${featureTitle}`,
      body: passed
        ? `"${featureTitle}" passed every agreed check. The client can approve payment or open a dispute until ${until}. After that, payment can be released to the developer.`
        : `"${featureTitle}" failed at least one agreed check, so it stays unpaid. The developer can fix it and resubmit before the deadline.`,
      link: featureLink(p.id, featureId),
      projectId: p.id,
    });
  },

  async windowEnding(projectId: string, featureId: string, featureTitle: string, endsAt: Date) {
    const p = await loadProject(projectId);
    if (!p) return;
    await notify({
      kind: 'WindowEnding',
      userIds: [p.clientId, p.developerId],
      title: `Review window ends soon: ${featureTitle}`,
      body: `The review window for "${featureTitle}" ends at ${endsAt.toUTCString()}. The client can approve or open a dispute until then; after that, anyone can release payment to the developer.`,
      link: featureLink(p.id, featureId),
      projectId: p.id,
    });
  },

  async disputeOpened(disputeId: string) {
    const d = await prisma.dispute.findUnique({
      where: { id: disputeId },
      select: { id: true, checkName: true, openedById: true, projectId: true, featureId: true, feature: { select: { title: true } } },
    });
    if (!d) return;
    const p = await loadProject(d.projectId);
    if (!p) return;
    await notify({
      kind: 'Dispute',
      userIds: [p.reviewerId],
      title: `Dispute to review: ${d.feature.title}`,
      body: `A dispute was opened on "${d.feature.title}" about the check "${d.checkName}". Decide whether that check was met under the agreement. If there is no decision within 7 days, the fallback rule applies.`,
      link: `/reviewer/disputes/${d.id}`,
      projectId: p.id,
    });
    await notify({
      kind: 'Dispute',
      userIds: [p.clientId, p.developerId],
      actorId: d.openedById,
      title: `Dispute opened: ${d.feature.title}`,
      body: `A dispute was opened on "${d.feature.title}" about the check "${d.checkName}". Only this feature's funds are frozen. You can reply with evidence.`,
      link: featureLink(p.id, d.featureId),
      projectId: p.id,
    });
  },

  async disputeDecided(disputeId: string) {
    const d = await prisma.dispute.findUnique({
      where: { id: disputeId },
      select: { status: true, projectId: true, featureId: true, feature: { select: { title: true, price: true } } },
    });
    if (!d) return;
    const p = await loadProject(d.projectId);
    if (!p) return;
    const price = amount(d.feature.price, p.tokenSymbol);
    const outcome: Record<string, string> = {
      ResolvedPayDeveloper: `The reviewer decided the check was met. ${price} was paid to the developer.`,
      ResolvedRefundClient: `The reviewer decided the check was not met. ${price} was refunded to the client.`,
      TimedOutPayDeveloper: `The reviewer did not decide within 7 days. Because all checks had passed, the fallback rule paid ${price} to the developer.`,
      TimedOutNoDecision: `The reviewer did not decide within 7 days. The checks had not passed, so the feature is back to "tests failed": the developer can resubmit before the deadline, and the client can reclaim after the deadline and grace period.`,
    };
    await notify({
      kind: 'Decision',
      userIds: [p.clientId, p.developerId],
      title: `Dispute decided: ${d.feature.title}`,
      body: outcome[d.status] ?? 'The dispute was closed.',
      link: featureLink(p.id, d.featureId),
      projectId: p.id,
    });
  },

  async paid(projectId: string, featureId: string, featureTitle: string, price: { toString(): string }, actorId: string) {
    const p = await loadProject(projectId);
    if (!p) return;
    await notify({
      kind: 'Payment',
      userIds: [p.developerId, p.clientId],
      actorId,
      title: `Payment released: ${featureTitle}`,
      body: `${amount(price, p.tokenSymbol)} for "${featureTitle}" was released to the developer.`,
      link: featureLink(p.id, featureId),
      projectId: p.id,
    });
  },

  async reclaimed(projectId: string, featureId: string, featureTitle: string, price: { toString(): string }) {
    const p = await loadProject(projectId);
    if (!p) return;
    await notify({
      kind: 'Refund',
      userIds: [p.developerId],
      title: `Funds reclaimed: ${featureTitle}`,
      body: `"${featureTitle}" had no passing submission by its deadline plus grace period, so the client reclaimed its ${amount(price, p.tokenSymbol)}. Other features are not affected.`,
      link: featureLink(p.id, featureId),
      projectId: p.id,
    });
  },

  async extensionRequested(projectId: string, featureId: string, featureTitle: string, newDeadline: Date) {
    const p = await loadProject(projectId);
    if (!p) return;
    await notify({
      kind: 'Extension',
      userIds: [p.clientId],
      title: `More time requested: ${featureTitle}`,
      body: `${p.developer.displayName} asked to move the deadline of "${featureTitle}" to ${newDeadline.toUTCString()}. Accept or refuse it on the feature page.`,
      link: featureLink(p.id, featureId),
      projectId: p.id,
    });
  },

  async extensionAnswered(projectId: string, featureId: string, featureTitle: string, newDeadline: Date, accepted: boolean) {
    const p = await loadProject(projectId);
    if (!p) return;
    await notify({
      kind: 'Extension',
      userIds: [p.developerId],
      title: accepted ? `Extension accepted: ${featureTitle}` : `Extension refused: ${featureTitle}`,
      body: accepted
        ? `The client accepted the new deadline for "${featureTitle}": ${newDeadline.toUTCString()}.`
        : `The client kept the original deadline for "${featureTitle}".`,
      link: featureLink(p.id, featureId),
      projectId: p.id,
    });
  },

  async earlyCancel(projectId: string, actorId: string, what: 'offered' | 'withdrawn' | 'accepted') {
    const p = await loadProject(projectId);
    if (!p) return;
    const text = {
      offered: { title: `Offer to end early: ${p.title}`, body: `The other side offered to end "${p.title}" now with a split of the locked funds. Open the project to accept it or make a different offer.` },
      withdrawn: { title: `Offer withdrawn: ${p.title}`, body: `The offer to end "${p.title}" early was withdrawn. The project continues as agreed.` },
      accepted: { title: `Project ended early: ${p.title}`, body: `Both sides agreed to end "${p.title}" early. The contract paid out the agreed split.` },
    }[what];
    await notify({
      kind: 'EarlyCancel',
      userIds: [p.clientId, p.developerId],
      actorId,
      ...text,
      link: projectLink(p.id),
      projectId: p.id,
    });
  },
};

type Events = typeof events;

/** The event helpers, each made safe: a failure is logged and never reaches the route. */
export const notifyEvents = Object.fromEntries(
  Object.entries(events).map(([name, fn]) => [
    name,
    async (...args: unknown[]) => {
      try {
        await (fn as (...a: unknown[]) => Promise<void>)(...args);
      } catch (err) {
        console.warn(`[notify] ${name} failed:`, (err as Error).message);
      }
    },
  ])
) as Events;
