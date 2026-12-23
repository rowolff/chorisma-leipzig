const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const BEARER_REGEX = /Bearer\s+[A-Za-z0-9._~+/-]+=*/gi;
const QUERY_TOKEN_REGEX = /([?&](?:token|code|secret|password|key)=)[^&\s#]+/gi;
const LONG_HEX_REGEX = /\b[0-9a-f]{32,}\b/gi;

/**
 * Entfernt Query-Parameter & Fragmente aus Pfaden, damit z. B.
 * /checkin?token=... oder /invite?token=... niemals in Fehlerlogs landen.
 */
export function sanitizeRoutePath(rawRoute: string): string {
    const trimmed = rawRoute.trim();
    if (!trimmed) return '/';

    try {
        if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
            const parsed = new URL(trimmed);
            return parsed.pathname.slice(0, 180) || '/';
        }
    } catch {
        // Fallback auf String-Split
    }

    const withoutQuery = trimmed.split(/[?#]/)[0] ?? '/';
    const normalized = withoutQuery.startsWith('/')
        ? withoutQuery
        : `/${withoutQuery}`;
    return normalized.slice(0, 180);
}

/**
 * Maskiert potenzielle personenbezogene Daten oder Tokens in Fehlermeldungen & Stacktraces.
 */
export function scrubPii(input: string, maxLength: number): string {
    return input
        .replace(EMAIL_REGEX, '[redacted-email]')
        .replace(BEARER_REGEX, 'Bearer [redacted-token]')
        .replace(QUERY_TOKEN_REGEX, '$1[redacted]')
        .replace(LONG_HEX_REGEX, '[redacted-token]')
        .slice(0, maxLength);
}
