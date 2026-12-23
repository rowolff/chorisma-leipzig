import type { Env } from '../env.js';

export interface EmailMessage {
    to: string;
    subject: string;
    text: string;
    html?: string;
}

/**
 * Harte Datenschutz-Regel (AGENTS.md §4.2):
 * Wenn EMAIL_MODE !== "live", dürfen NIEMALS externe E-Mail-APIs aufgerufen werden!
 */
export async function sendEmail(env: Env, message: EmailMessage): Promise<void> {
    if (env.EMAIL_MODE !== 'live') {
        console.log(
            JSON.stringify(
                {
                    event: 'email_mock_dispatched',
                    env: env.APP_ENV,
                    from: env.EMAIL_FROM,
                    replyTo: env.EMAIL_REPLY_TO,
                    to: message.to,
                    subject: message.subject,
                    text: message.text,
                },
                null,
                2,
            ),
        );
        return;
    }

    // Live-Provider (Brevo/Resend) wird vor Produktions-Go-Live über Worker Secrets angebunden.
    throw new Error(
        'EMAIL_MODE=live ist noch nicht mit einem externen E-Mail-Provider konfiguriert.',
    );
}
