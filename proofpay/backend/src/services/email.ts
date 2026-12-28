/**
 * Outgoing notification email (SRS FR-9.1).
 *
 * EMAIL_PROVIDER picks how mail is sent:
 *   - "resend":  Resend's HTTP API (needs EMAIL_API_KEY and EMAIL_FROM)
 *   - "console": print the email to the server log (local development)
 *   - unset:     no email is sent; in-app notifications still work
 */
export interface NotificationPayload {
  to: string;
  subject: string;
  body: string;
}

export function isEmailConfigured(): boolean {
  const provider = process.env.EMAIL_PROVIDER?.trim().toLowerCase();
  if (provider === 'console') return true;
  if (provider === 'resend') return Boolean(process.env.EMAIL_API_KEY?.trim() && process.env.EMAIL_FROM?.trim());
  return false;
}

export async function sendNotificationEmail(payload: NotificationPayload): Promise<{ sent: boolean }> {
  if (!payload.to || !isEmailConfigured()) return { sent: false };
  const provider = process.env.EMAIL_PROVIDER!.trim().toLowerCase();

  if (provider === 'console') {
    console.log(`[email] to=${payload.to} subject="${payload.subject}"\n${payload.body}`);
    return { sent: true };
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.EMAIL_API_KEY!.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM!.trim(),
      to: [payload.to],
      subject: payload.subject,
      text: payload.body,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Email provider returned ${response.status}`);
  }
  return { sent: true };
}
