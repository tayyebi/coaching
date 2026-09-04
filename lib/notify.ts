/**
 * Outbound notifications.
 *
 * Email today; the interface is deliberately narrow so an Iranian SMS provider (Kavenegar,
 * SMS.ir) can be added as a second channel without touching the callers. With no SMTP
 * server configured, messages go to the server console so the flow stays testable.
 */

export type Notification = {
  to: string;
  subject: string;
  text: string;
};

export async function sendEmail(message: Notification): Promise<void> {
  if (!process.env.SMTP_HOST) {
    console.log(`\n[email → ${message.to}] ${message.subject}\n${message.text}\n`);
    return;
  }

  const port = Number(process.env.SMTP_PORT) || 587;
  console.log(
    `[email] sending "${message.subject}" to ${message.to} via ${process.env.SMTP_HOST}:${port}...`,
  );
  try {
    const { createTransport } = await import("nodemailer");
    const transport = createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
        : undefined,
    });
    const info = await transport.sendMail({
      to: message.to,
      from: process.env.EMAIL_FROM,
      subject: message.subject,
      text: message.text,
      html: `<div dir="rtl" style="font-family:Tahoma,sans-serif;line-height:2">${message.text
        .split("\n")
        .map((line) => `<p>${line}</p>`)
        .join("")}</div>`,
    });
    console.log(`[email] sent to ${message.to}: messageId=${info.messageId}`);
  } catch (error) {
    // The reminders cron already claims its NotificationLog row before calling this — a
    // thrown error here would crash the whole sweep and, since the row is already claimed,
    // that reminder would never be retried. Log it and move on instead.
    console.error(
      `[email] failed to send "${message.subject}" to ${message.to}:`,
      error instanceof Error ? error.message : error,
    );
  }
}
