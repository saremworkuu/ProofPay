export interface NotificationPayload {
  to: string;
  subject: string;
  body: string;
}

export async function sendNotificationEmail(
  payload: NotificationPayload
): Promise<{ queued: boolean }> {
  if (!process.env.EMAIL_API_KEY || !payload.to) {
    return { queued: false };
  }
  // Connect your SMTP / transactional email SDK here in production.
  return { queued: true };
}
