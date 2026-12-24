import type { MiddlewareHandler } from 'hono';
import { eq, lt } from 'drizzle-orm';
import type { AppDb } from '../db/index.js';
import { rateLimitBuckets } from '../db/schema.js';
import type { AppBindings } from '../env.js';
import { resolveAuthSecret } from '../lib/auth.js';
import { sha256Hex } from '../lib/crypto.js';

export interface RateLimitOptions {
    bucket: string;
    maxRequests: number;
    windowSeconds: number;
}

function extractClientIp(headers: Headers): string {
    const cfIp = headers.get('cf-connecting-ip')?.trim();
    if (cfIp) return cfIp;

    const xff = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
    if (xff) return xff;

    return 'unknown';
}

/**
 * D1-gestütztes Rate-Limiting über alle Worker-Isolates hinweg.
 * Speichert NIEMALS Klartext-IPs, sondern ausschließlich SHA-256(bucket:ip:secret).
 */
export function createRateLimitMiddleware(
    getDb: (c: { env: AppBindings['Bindings'] }) => AppDb,
    options: RateLimitOptions,
): MiddlewareHandler<AppBindings> {
    return async (c, next) => {
        const db = getDb(c);
        const now = new Date();
        const nowMs = now.getTime();
        const windowMs = options.windowSeconds * 1000;

        const ip = extractClientIp(c.req.raw.headers);
        const secret = resolveAuthSecret(c.env);
        const key = await sha256Hex(`${options.bucket}:${ip}:${secret}`);

        const [existing] = await db
            .select()
            .from(rateLimitBuckets)
            .where(eq(rateLimitBuckets.key, key))
            .limit(1);

        if (!existing || existing.windowResetAt.getTime() <= nowMs) {
            const resetAt = new Date(nowMs + windowMs);
            if (existing) {
                await db
                    .update(rateLimitBuckets)
                    .set({ count: 1, windowResetAt: resetAt })
                    .where(eq(rateLimitBuckets.key, key));
            } else {
                await db.insert(rateLimitBuckets).values({
                    key,
                    count: 1,
                    windowResetAt: resetAt,
                });
            }

            // Abgelaufene Buckets regelmäßig bereinigen
            await db
                .delete(rateLimitBuckets)
                .where(lt(rateLimitBuckets.windowResetAt, now));

            await next();
            return;
        }

        if (existing.count >= options.maxRequests) {
            const retryAfterSeconds = Math.max(
                1,
                Math.ceil((existing.windowResetAt.getTime() - nowMs) / 1000),
            );
            c.header('Retry-After', String(retryAfterSeconds));
            return c.json(
                {
                    error: 'Zu viele Anfragen. Bitte versuche es in einigen Minuten erneut.',
                },
                429,
            );
        }

        await db
            .update(rateLimitBuckets)
            .set({ count: existing.count + 1 })
            .where(eq(rateLimitBuckets.key, key));

        await next();
    };
}
