import type { Env } from '../env.js';

export interface EmailMessage {
    to: string;
    toName?: string;
    subject: string;
    text: string;
    html?: string;
    replyTo?: string;
}

export interface EmailSendResult {
    delivered: boolean;
    mode: 'mock' | 'brevo';
    messageId?: string;
}

export interface EmailSenderOptions {
    fetchImpl?: typeof fetch;
}

const BREVO_SMTP_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

/**
 * Zerlegt RFC-5322-Format `"CHORisma Leipzig e.V. <news@chorisma-leipzig.app>"`
 * oder reine E-Mail-Adressen in das Brevo-Sender-Objekt.
 */
export function parseSenderAddress(raw: string): { name?: string; email: string } {
    const trimmed = raw.trim();
    const match = /^(.*?)<([^>]+)>$/.exec(trimmed);
    if (match) {
        const name = match[1]!.trim().replace(/^["']|["']$/g, '');
        const email = match[2]!.trim();
        return name ? { name, email } : { email };
    }
    return { email: trimmed };
}

/**
 * Harte Datenschutz-Regel (AGENTS.md §4.2):
 * Wenn EMAIL_MODE !== "live", dürfen NIEMALS externe E-Mail-APIs aufgerufen werden!
 * Im Live-Betrieb wird Brevo (EU-Anbieter) über die direkte HTTP-REST-API angesprochen.
 */
export async function sendEmail(
    env: Env,
    message: EmailMessage,
    options?: EmailSenderOptions,
): Promise<EmailSendResult> {
    const replyTo = message.replyTo ?? env.EMAIL_REPLY_TO;

    if (env.EMAIL_MODE !== 'live') {
        console.log(
            JSON.stringify(
                {
                    event: 'email_mock_dispatched',
                    env: env.APP_ENV,
                    from: env.EMAIL_FROM,
                    replyTo,
                    to: message.to,
                    subject: message.subject,
                    text: message.text,
                },
                null,
                2,
            ),
        );
        return { delivered: false, mode: 'mock' };
    }

    const apiKey = env.EMAIL_API_KEY?.trim();
    if (!apiKey) {
        throw new Error(
            'EMAIL_MODE=live erfordert das Worker-Secret EMAIL_API_KEY (Brevo API-Schlüssel).',
        );
    }

    const sender = parseSenderAddress(env.EMAIL_FROM);
    const payload: Record<string, unknown> = {
        sender,
        to: [
            message.toName
                ? { email: message.to.trim(), name: message.toName.trim() }
                : { email: message.to.trim() },
        ],
        subject: message.subject,
        textContent: message.text,
    };

    if (message.html) {
        payload.htmlContent = message.html;
    }

    if (replyTo && replyTo.trim().length > 0) {
        payload.replyTo = parseSenderAddress(replyTo);
    }

    const fetchFn = options?.fetchImpl ?? fetch;
    const res = await fetchFn(BREVO_SMTP_ENDPOINT, {
        method: 'POST',
        headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'api-key': apiKey,
        },
        body: JSON.stringify(payload),
    });

    if (!res.ok) {
        const bodyText = await res.text().catch(() => '');
        throw new Error(
            `Brevo-Versand fehlgeschlagen (HTTP ${res.status}): ${bodyText.slice(0, 300)}`,
        );
    }

    const data = (await res.json().catch(() => null)) as
        | { messageId?: string }
        | null;

    return {
        delivered: true,
        mode: 'brevo',
        messageId: data?.messageId,
    };
}
