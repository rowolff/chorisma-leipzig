import type { Env } from '../env.js';

/**
 * Ermittelt erlaubte Origins strikt umgebungsabhängig:
 * `http://localhost:5173` und `http://127.0.0.1:5173` sind AUSSCHLIESSLICH
 * in `APP_ENV === "local"` zulässig – niemals in Staging oder Production.
 */
export function getAllowedOrigins(env: Env): string[] {
    const origins = new Set<string>();

    if (env.APP_URL?.trim()) {
        origins.add(env.APP_URL.trim().replace(/\/$/, ''));
    }

    const extraOrigins = (env.EXTRA_TRUSTED_ORIGINS ?? '')
        .split(',')
        .map((o) => o.trim().replace(/\/$/, ''))
        .filter(Boolean);

    for (const origin of extraOrigins) {
        origins.add(origin);
    }

    if (env.APP_ENV === 'local') {
        origins.add('http://localhost:5173');
        origins.add('http://127.0.0.1:5173');
    }

    return Array.from(origins);
}
