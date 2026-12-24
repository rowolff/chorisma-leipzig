import { Hono } from 'hono';
import { desc, eq, gte, lt, sql } from 'drizzle-orm';
import { ReportClientErrorSchema } from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import { appErrorLogs } from '../db/schema.js';
import type { AppBindings } from '../env.js';
import { sanitizeRoutePath, scrubPii } from '../lib/pii-scrub.js';

export const ERROR_LOG_RETENTION_DAYS = 30;
export const MAX_TELEMETRY_ERRORS_PER_HOUR = 60;

export async function purgeExpiredErrorLogs(
    db: AppDb,
    now = new Date(),
): Promise<void> {
    const cutoff = new Date(
        now.getTime() - ERROR_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000,
    );
    await db.delete(appErrorLogs).where(lt(appErrorLogs.createdAt, cutoff));
}

export async function recordAnonymizedError(
    db: AppDb,
    payload: {
        source:
            | 'window_error'
            | 'unhandled_rejection'
            | 'svelte_error'
            | 'api_error'
            | 'server_error';
        severity?: 'error' | 'warn';
        message: string;
        stack?: string | null;
        route: string;
        statusCode?: number | null;
        browserFamily?: string | null;
        osFamily?: string | null;
        appVersion?: string | null;
    },
    now = new Date(),
): Promise<string> {
    const id = crypto.randomUUID();
    await db.insert(appErrorLogs).values({
        id,
        source: payload.source,
        severity: payload.severity ?? 'error',
        message: scrubPii(payload.message, 500),
        stack: payload.stack ? scrubPii(payload.stack, 3500) : null,
        route: sanitizeRoutePath(payload.route),
        statusCode: payload.statusCode ?? null,
        browserFamily: payload.browserFamily
            ? payload.browserFamily.slice(0, 40)
            : null,
        osFamily: payload.osFamily ? payload.osFamily.slice(0, 40) : null,
        appVersion: payload.appVersion
            ? payload.appVersion.slice(0, 40)
            : null,
        createdAt: now,
    });

    // Speicherbegrenzung & 30-Tage-Frist direkt mitbereinigen
    await purgeExpiredErrorLogs(db, now);
    return id;
}

/**
 * Öffentlicher Endpunkt für anonymisierte Client-Fehlerberichte (ohne PII, ohne Cookies/IPs).
 */
export function createPublicTelemetryRoutes(
    getDb: (c: { env: AppBindings['Bindings'] }) => AppDb,
) {
    const router = new Hono<AppBindings>();

    router.post('/error', async (c) => {
        const db = getDb(c);
        const body = await c.req.json().catch(() => null);
        const parsed = ReportClientErrorSchema.safeParse(body);
        if (!parsed.success) {
            return c.json({ error: 'Ungültiger Fehlerbericht.' }, 400);
        }

        // Globale Missbrauchs-Obergrenze pro Stunde (Schutz gegen D1-Log-Flooding)
        const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
        const [recentCount] = await db
            .select({ count: sql<number>`count(*)` })
            .from(appErrorLogs)
            .where(gte(appErrorLogs.createdAt, oneHourAgo));

        if (Number(recentCount?.count ?? 0) >= MAX_TELEMETRY_ERRORS_PER_HOUR) {
            return c.json(
                { error: 'Telemetrie-Kontingent vorübergehend erschöpft.' },
                429,
            );
        }

        const id = await recordAnonymizedError(db, {
            source: parsed.data.source,
            severity: parsed.data.severity,
            message: parsed.data.message,
            stack: parsed.data.stack ?? null,
            route: parsed.data.route,
            statusCode: parsed.data.statusCode ?? null,
            browserFamily: parsed.data.browserFamily ?? null,
            osFamily: parsed.data.osFamily ?? null,
            appVersion: parsed.data.appVersion ?? null,
        });

        return c.json({ ok: true, id }, 201);
    });

    return router;
}

/**
 * Admin-Endpunkt zum Einsehen und Bereinigen der anonymisierten Fehlerlogs.
 */
export function createBoardTelemetryRoutes(
    getDb: (c: { env: AppBindings['Bindings'] }) => AppDb,
) {
    const router = new Hono<AppBindings>();

    router.get('/errors', async (c) => {
        const db = getDb(c);
        const now = new Date();
        await purgeExpiredErrorLogs(db, now);

        const rows = await db
            .select()
            .from(appErrorLogs)
            .orderBy(desc(appErrorLogs.createdAt))
            .limit(100);

        const dayAgo = now.getTime() - 24 * 60 * 60 * 1000;
        const weekAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000;

        let last24h = 0;
        let last7d = 0;
        for (const r of rows) {
            const ts = r.createdAt.getTime();
            if (ts >= dayAgo) last24h += 1;
            if (ts >= weekAgo) last7d += 1;
        }

        return c.json({
            retentionDays: ERROR_LOG_RETENTION_DAYS,
            summary: {
                total: rows.length,
                last24h,
                last7d,
            },
            errors: rows.map((r) => ({
                id: r.id,
                source: r.source,
                severity: r.severity,
                message: r.message,
                stack: r.stack,
                route: r.route,
                statusCode: r.statusCode,
                browserFamily: r.browserFamily,
                osFamily: r.osFamily,
                appVersion: r.appVersion,
                createdAt: r.createdAt.getTime(),
            })),
        });
    });

    router.delete('/errors/:id', async (c) => {
        const db = getDb(c);
        const id = c.req.param('id');
        await db.delete(appErrorLogs).where(eq(appErrorLogs.id, id));
        return c.json({ ok: true });
    });

    router.delete('/errors', async (c) => {
        const db = getDb(c);
        await db.delete(appErrorLogs);
        return c.json({ ok: true });
    });

    return router;
}
