import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { beforeAll, describe, expect, it } from 'vitest';
import { CURRENT_PRIVACY_POLICY_VERSION } from '@chorisma/shared';
import { createApp } from './app.js';
import type { AppDb } from './db/index.js';
import { appErrorLogs, rateLimitBuckets, schema } from './db/schema.js';
import { getAllowedOrigins } from './lib/origins.js';
import {
    DEV_INVITE_TOKEN,
    DEV_SEED_PASSWORD,
    seedDatabase,
} from './db/seed.js';
import type { Env } from './env.js';
import { sanitizeRoutePath, scrubPii } from './lib/pii-scrub.js';

const testEnv: Env = {
    DB: {} as D1Database,
    APP_ENV: 'local',
    APP_URL: 'http://localhost:5173',
    EMAIL_MODE: 'mock',
    EMAIL_FROM: 'CHORisma Test <noreply@example.test>',
    EMAIL_REPLY_TO: 'chorisma2000@gmail.com',
    ALLOW_SEED: 'true',
    BETTER_AUTH_SECRET:
        'test-secret-for-vitest-only-must-be-at-least-32-chars',
    BETTER_AUTH_URL: 'http://localhost:8787',
};

function applyAllMigrations(sqlite: Database.Database): void {
    const __filename = fileURLToPath(import.meta.url);
    const migrationsDir = path.resolve(path.dirname(__filename), '../drizzle');
    const sqlFiles = fs
        .readdirSync(migrationsDir)
        .filter((f) => f.endsWith('.sql'))
        .sort();

    for (const file of sqlFiles) {
        const sqlContent = fs.readFileSync(
            path.join(migrationsDir, file),
            'utf-8',
        );
        const statements = sqlContent
            .split('--> statement-breakpoint')
            .map((s) => s.trim())
            .filter(Boolean);
        for (const stmt of statements) {
            sqlite.exec(stmt);
        }
    }
}

async function signIn(
    app: ReturnType<typeof createApp>,
    email: string,
    password = DEV_SEED_PASSWORD,
): Promise<string> {
    const res = await app.request(
        '/api/auth/sign-in/email',
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: 'http://localhost:5173',
            },
            body: JSON.stringify({ email, password }),
        },
        testEnv,
    );
    expect(res.status).toBe(200);
    return res.headers.get('set-auth-token')!;
}

describe('PII-Bereinigung (sanitizeRoutePath & scrubPii)', () => {
    it('entfernt Query-Tokens und Fragmente aus Routen', () => {
        expect(sanitizeRoutePath('/checkin?token=super-secret-123#top')).toBe(
            '/checkin',
        );
        expect(
            sanitizeRoutePath('https://app.chorisma-leipzig.de/invite?token=abc'),
        ).toBe('/invite');
    });

    it('maskiert E-Mails, Bearer-Tokens und Query-Secrets in Fehlermeldungen', () => {
        const raw =
            'Fehler für max.muster@example.test mit Bearer eyJhbGciOi.test.sig bei /reset?token=geheim123';
        const scrubbed = scrubPii(raw, 500);
        expect(scrubbed).not.toContain('max.muster@example.test');
        expect(scrubbed).not.toContain('eyJhbGciOi');
        expect(scrubbed).not.toContain('geheim123');
        expect(scrubbed).toContain('[redacted-email]');
        expect(scrubbed).toContain('Bearer [redacted-token]');
    });
});

describe('Datenschutz-Kenntnisnahme & Anonymisierte Fehlertelemetrie', () => {
    let sqlite: Database.Database;
    let db: ReturnType<typeof drizzle<typeof schema>>;
    let app: ReturnType<typeof createApp>;
    let memberToken: string;
    let boardToken: string;
    let adminToken: string;

    beforeAll(async () => {
        sqlite = new Database(':memory:');
        sqlite.pragma('foreign_keys = ON');
        applyAllMigrations(sqlite);
        db = drizzle(sqlite, { schema });
        await seedDatabase(db);
        app = createApp(db as unknown as AppDb);

        memberToken = await signIn(app, 'mitglied@example.test');
        boardToken = await signIn(app, 'vorstand@example.test');
        adminToken = await signIn(app, 'admin@example.test');
    });

    it('speichert serverseitige Datenschutz-Kenntnisnahme über POST /api/me/privacy-accept', async () => {
        const acceptRes = await app.request(
            '/api/me/privacy-accept',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${memberToken}`,
                },
                body: JSON.stringify({
                    version: CURRENT_PRIVACY_POLICY_VERSION,
                }),
            },
            testEnv,
        );
        expect(acceptRes.status).toBe(200);

        const meRes = await app.request(
            '/api/me',
            { headers: { Authorization: `Bearer ${memberToken}` } },
            testEnv,
        );
        expect(meRes.status).toBe(200);
        const me = (await meRes.json()) as {
            user: {
                privacyAcceptedAt: number | null;
                privacyPolicyVersion: string | null;
            };
        };
        expect(me.user.privacyPolicyVersion).toBe(
            CURRENT_PRIVACY_POLICY_VERSION,
        );
        expect(typeof me.user.privacyAcceptedAt).toBe('number');
    });

    it('speichert Datenschutz-Version direkt bei Einladungs-Annahme (/api/invitations/accept)', async () => {
        const res = await app.request(
            '/api/invitations/accept',
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    token: DEV_INVITE_TOKEN,
                    password: 'InvitedPrivacyPassword2026!',
                    privacyPolicyVersion: CURRENT_PRIVACY_POLICY_VERSION,
                }),
            },
            testEnv,
        );
        expect(res.status).toBe(201);

        const newToken = await signIn(
            app,
            'johanna.silberklang@example.test',
            'InvitedPrivacyPassword2026!',
        );
        const me = (await (
            await app.request(
                '/api/me',
                { headers: { Authorization: `Bearer ${newToken}` } },
                testEnv,
            )
        ).json()) as {
            user: {
                privacyAcceptedAt: number | null;
                privacyPolicyVersion: string | null;
            };
        };
        expect(me.user.privacyPolicyVersion).toBe(
            CURRENT_PRIVACY_POLICY_VERSION,
        );
        expect(me.user.privacyAcceptedAt).toBeTruthy();
    });

    it('nimmt anonymisierte Fehlerberichte entgegen, bereinigt PII, beschränkt Zugriff auf Admins und löscht >30 Tage alte Logs', async () => {
        // 45 Tage alten Eintrag direkt einfügen -> muss automatisch bereinigt werden
        const oldDate = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
        db.insert(appErrorLogs)
            .values({
                id: 'old-expired-log',
                source: 'window_error',
                severity: 'error',
                message: 'Alter Fehler',
                route: '/',
                createdAt: oldDate,
            })
            .run();

        // Client meldet Fehler mit versehentlicher E-Mail & Query-Token
        const postRes = await app.request(
            '/api/telemetry/error',
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    source: 'window_error',
                    message: 'TypeError für nutzer@example.test beim Laden',
                    route: '/checkin?token=ultra-geheim-123456',
                    browserFamily: 'Safari',
                    osFamily: 'iOS',
                }),
            },
            testEnv,
        );
        expect(postRes.status).toBe(201);

        // Member & Board dürfen Admin-Telemetrie NICHT abrufen (403)
        const memberRes = await app.request(
            '/api/board/telemetry/errors',
            { headers: { Authorization: `Bearer ${memberToken}` } },
            testEnv,
        );
        expect(memberRes.status).toBe(403);

        const boardRes = await app.request(
            '/api/board/telemetry/errors',
            { headers: { Authorization: `Bearer ${boardToken}` } },
            testEnv,
        );
        expect(boardRes.status).toBe(403);

        // Admin darf abrufen und sieht bereinigten Fehler ohne abgelaufenen Eintrag
        const adminRes = await app.request(
            '/api/board/telemetry/errors',
            { headers: { Authorization: `Bearer ${adminToken}` } },
            testEnv,
        );
        expect(adminRes.status).toBe(200);
        const data = (await adminRes.json()) as {
            retentionDays: number;
            errors: Array<{ id: string; message: string; route: string }>;
        };
        expect(data.retentionDays).toBe(30);
        expect(data.errors.some((e) => e.id === 'old-expired-log')).toBe(false);
        expect(data.errors.length).toBe(1);
        expect(data.errors[0]!.route).toBe('/checkin');
        expect(data.errors[0]!.message).not.toContain('nutzer@example.test');
        expect(data.errors[0]!.message).toContain('[redacted-email]');

        // Admin kann Fehlerlog leeren
        const clearRes = await app.request(
            '/api/board/telemetry/errors',
            {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${adminToken}` },
            },
            testEnv,
        );
        expect(clearRes.status).toBe(200);
    });

    it('setzt HTTP Security Headers auf API-Antworten und sperrt localhost-Origins außerhalb local', async () => {
        const res = await app.request('/api/health', {}, testEnv);
        expect(res.status).toBe(200);
        expect(res.headers.get('x-frame-options')).toBe('DENY');
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('referrer-policy')).toBe('no-referrer');
        expect(res.headers.get('strict-transport-security')).toContain('max-age=');

        const prodOrigins = getAllowedOrigins({
            ...testEnv,
            APP_ENV: 'production',
            APP_URL: 'https://app.chorisma-leipzig.de',
        });
        expect(prodOrigins).toEqual(['https://app.chorisma-leipzig.de']);
        expect(prodOrigins).not.toContain('http://localhost:5173');

        const localOrigins = getAllowedOrigins(testEnv);
        expect(localOrigins).toContain('http://localhost:5173');
    });

    it('begrenzt öffentliche Auth-Anfragen per D1-Rate-Limit (429) ohne Klartext-IPs zu speichern', async () => {
        const testIp = '203.0.113.42';
        for (let i = 0; i < 5; i++) {
            const res = await app.request(
                '/api/auth/request-password-reset',
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'CF-Connecting-IP': testIp,
                    },
                    body: JSON.stringify({
                        email: 'unknown@example.test',
                        redirectTo: 'http://localhost:5173/reset-password',
                    }),
                },
                testEnv,
            );
            expect(res.status).not.toBe(429);
        }

        const blocked = await app.request(
            '/api/auth/request-password-reset',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'CF-Connecting-IP': testIp,
                },
                body: JSON.stringify({
                    email: 'unknown@example.test',
                    redirectTo: 'http://localhost:5173/reset-password',
                }),
            },
            testEnv,
        );
        expect(blocked.status).toBe(429);
        expect(blocked.headers.get('retry-after')).toBeTruthy();

        const buckets = db.select().from(rateLimitBuckets).all();
        expect(buckets.length).toBeGreaterThan(0);
        for (const bucket of buckets) {
            expect(bucket.key).not.toContain(testIp);
            expect(bucket.key).toMatch(/^[0-9a-f]{64}$/);
        }
    });
});
