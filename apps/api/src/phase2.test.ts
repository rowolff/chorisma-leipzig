import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { beforeAll, describe, expect, it } from 'vitest';
import { getCanonicalRedirectUrl } from '@chorisma/shared';
import { createApp } from './app.js';
import type { AppDb } from './db/index.js';
import { schema } from './db/schema.js';
import { DEV_SEED_PASSWORD, seedDatabase } from './db/seed.js';
import { buildBootstrapAdminSql } from './db/bootstrap-admin.js';
import type { Env } from './env.js';
import { parseSenderAddress, sendEmail } from './lib/email.js';
import type { AttachmentStorage } from './services/news-service.js';

const testEnv: Env = {
    DB: {} as D1Database,
    APP_ENV: 'local',
    APP_URL: 'http://localhost:5173',
    EMAIL_MODE: 'mock',
    EMAIL_FROM: 'CHORisma Leipzig e.V. <news@chorisma-leipzig.app>',
    EMAIL_REPLY_TO: 'chorisma2000@gmail.com',
    ALLOW_SEED: 'true',
    BETTER_AUTH_SECRET:
        'test-secret-for-vitest-only-must-be-at-least-32-chars',
    BETTER_AUTH_URL: 'http://localhost:8787',
};

function createMemoryStorage(): {
    storage: AttachmentStorage;
    store: Map<string, Uint8Array>;
} {
    const store = new Map<string, Uint8Array>();
    const storage: AttachmentStorage = {
        async put(key, data) {
            const bytes =
                data instanceof Uint8Array
                    ? new Uint8Array(data)
                    : new Uint8Array(data);
            store.set(key, bytes);
        },
        async get(key) {
            const bytes = store.get(key);
            if (!bytes) return null;
            return {
                contentType: 'application/pdf',
                async arrayBuffer() {
                    return bytes.slice().buffer;
                },
            };
        },
        async delete(key) {
            store.delete(key);
        },
    };
    return { storage, store };
}

function applyDrizzleMigrations(sqlite: Database.Database): void {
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

async function signInAndGetBearerToken(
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
    const token = res.headers.get('set-auth-token');
    expect(token).toBeTruthy();
    return token!;
}

describe('Brevo E-Mail-Provider & Mock-Guard (Phase 2)', () => {
    it('parst RFC-5322 Absender korrekt', () => {
        expect(
            parseSenderAddress('CHORisma Leipzig e.V. <news@chorisma-leipzig.app>'),
        ).toEqual({
            name: 'CHORisma Leipzig e.V.',
            email: 'news@chorisma-leipzig.app',
        });
        expect(parseSenderAddress('chorisma2000@gmail.com')).toEqual({
            email: 'chorisma2000@gmail.com',
        });
    });

    it('ruft im Mock-Modus NIEMALS die externe Brevo-API auf', async () => {
        let called = false;
        const mockFetch: typeof fetch = async () => {
            called = true;
            return new Response('{}', { status: 200 });
        };

        const result = await sendEmail(
            { ...testEnv, EMAIL_MODE: 'mock', EMAIL_API_KEY: 'xkeysib-test' },
            {
                to: 'mitglied@example.test',
                subject: 'Test',
                text: 'Hallo',
            },
            { fetchImpl: mockFetch },
        );

        expect(called).toBe(false);
        expect(result.mode).toBe('mock');
        expect(result.delivered).toBe(false);
    });

    it('sendet im Live-Modus über Brevo REST-API mit Reply-To & einzelnem Empfänger', async () => {
        const requests: Array<{
            url: string;
            headers: Record<string, string>;
            body: Record<string, unknown>;
        }> = [];

        const mockFetch: typeof fetch = async (input, init) => {
            requests.push({
                url: String(input),
                headers: (init?.headers ?? {}) as Record<string, string>,
                body: JSON.parse(String(init?.body ?? '{}')),
            });
            return new Response(JSON.stringify({ messageId: '<msg-123@brevo>' }), {
                status: 201,
                headers: { 'Content-Type': 'application/json' },
            });
        };

        const result = await sendEmail(
            {
                ...testEnv,
                APP_ENV: 'production',
                EMAIL_MODE: 'live',
                EMAIL_API_KEY: 'xkeysib-live-demo-key',
            },
            {
                to: 'mira@example.test',
                toName: 'Mira Tonleiter',
                subject: '[CHORisma] Sommerkonzert',
                text: 'Alle Infos im Newsfeed.',
            },
            { fetchImpl: mockFetch },
        );

        expect(result).toEqual({
            delivered: true,
            mode: 'brevo',
            messageId: '<msg-123@brevo>',
        });
        expect(requests).toHaveLength(1);
        expect(requests[0]!.url).toBe('https://api.brevo.com/v3/smtp/email');
        expect(requests[0]!.headers['api-key']).toBe('xkeysib-live-demo-key');
        expect(requests[0]!.body.sender).toEqual({
            name: 'CHORisma Leipzig e.V.',
            email: 'news@chorisma-leipzig.app',
        });
        expect(requests[0]!.body.replyTo).toEqual({
            email: 'chorisma2000@gmail.com',
        });
        expect(requests[0]!.body.to).toEqual([
            { email: 'mira@example.test', name: 'Mira Tonleiter' },
        ]);
        expect(requests[0]!.body.bcc).toBeUndefined();
    });
});

describe('Phase 2 API – Chorleitung-RBAC, Newsfeed, R2-PDFs, Audit-Log & Passwortwechsel', () => {
    let app: ReturnType<typeof createApp>;
    let memoryStorage: ReturnType<typeof createMemoryStorage>;
    let adminToken: string;
    let boardToken: string;
    let choirDirectorToken: string;
    let memberToken: string;
    const brevoPayloads: Array<Record<string, unknown>> = [];

    beforeAll(async () => {
        const sqlite = new Database(':memory:');
        sqlite.pragma('foreign_keys = ON');
        applyDrizzleMigrations(sqlite);

        const db = drizzle(sqlite, { schema });
        await seedDatabase(db);

        memoryStorage = createMemoryStorage();
        app = createApp(db as unknown as AppDb, {
            storageOverride: memoryStorage.storage,
            emailOptions: {
                fetchImpl: async (_input, init) => {
                    brevoPayloads.push(JSON.parse(String(init?.body ?? '{}')));
                    return new Response(JSON.stringify({ messageId: '<ok>' }), {
                        status: 201,
                    });
                },
            },
        });

        adminToken = await signInAndGetBearerToken(app, 'admin@example.test');
        boardToken = await signInAndGetBearerToken(app, 'vorstand@example.test');
        choirDirectorToken = await signInAndGetBearerToken(
            app,
            'chorleitung@example.test',
        );
        memberToken = await signInAndGetBearerToken(app, 'mitglied@example.test');
    });

    it('gewährt Vereinsleitung (Vorstand + Chorleitung) Vollzugriff inkl. News, blockiert aber Audit-Log, Fehlerlogs & Rollenvergabe', async () => {
        const allowedPaths = [
            '/api/board/summary',
            '/api/board/news',
            '/api/board/rehearsals',
            '/api/board/absences',
            '/api/board/dues',
            '/api/board/members',
            '/api/board/trials',
            '/api/board/invitations',
            '/api/board/birthdays',
        ];
        for (const token of [boardToken, choirDirectorToken]) {
            for (const p of allowedPaths) {
                const res = await app.request(
                    p,
                    { headers: { Authorization: `Bearer ${token}` } },
                    testEnv,
                );
                expect(res.status, `Erwartet 200 für Vereinsleitung auf ${p}`).toBe(200);
            }

            const forbiddenPaths = [
                '/api/board/audit',
                '/api/board/telemetry/errors',
            ];
            for (const p of forbiddenPaths) {
                const res = await app.request(
                    p,
                    { headers: { Authorization: `Bearer ${token}` } },
                    testEnv,
                );
                expect(res.status, `Erwartet 403 für Vereinsleitung auf ${p}`).toBe(403);
            }
        }
    });

    it('validiert PDF-Uploads, speichert in R2 und schützt Downloads streng per Auth', async () => {
        // 1. Gefälschte Datei ohne PDF-Magic-Bytes ablehnen
        const fakeForm = new FormData();
        fakeForm.append(
            'file',
            new File([new TextEncoder().encode('<script>alert(1)</script>')], 'evil.pdf', {
                type: 'application/pdf',
            }),
        );
        const badRes = await app.request(
            '/api/board/news/attachments',
            {
                method: 'POST',
                headers: { Authorization: `Bearer ${choirDirectorToken}` },
                body: fakeForm,
            },
            testEnv,
        );
        expect(badRes.status).toBe(400);

        // 2. Gültiges PDF hochladen
        const pdfBytes = new TextEncoder().encode(
            '%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n',
        );
        const validForm = new FormData();
        validForm.append(
            'file',
            new File([pdfBytes], 'Konzertprogramm 2026.pdf', {
                type: 'application/pdf',
            }),
        );
        const uploadRes = await app.request(
            '/api/board/news/attachments',
            {
                method: 'POST',
                headers: { Authorization: `Bearer ${choirDirectorToken}` },
                body: validForm,
            },
            testEnv,
        );
        expect(uploadRes.status).toBe(201);
        const uploadBody = (await uploadRes.json()) as {
            attachment: { id: string; fileName: string; sizeBytes: number };
        };
        expect(uploadBody.attachment.fileName).toBe('Konzertprogramm 2026.pdf');
        expect(memoryStorage.store.size).toBe(1);

        // 3. News-Beitrag mit Anhang & Live-Brevo-Einzelversand veröffentlichen
        const liveEnv: Env = {
            ...testEnv,
            APP_ENV: 'production',
            EMAIL_MODE: 'live',
            EMAIL_API_KEY: 'xkeysib-vitest-key',
        };
        brevoPayloads.length = 0;

        const publishRes = await app.request(
            '/api/board/news',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${choirDirectorToken}`,
                },
                body: JSON.stringify({
                    title: 'Konzertprogramm & Ablauf Sommerkonzert',
                    bodyMarkdown: '## Programm\n\nBitte das **PDF** herunterladen.',
                    category: 'concert',
                    pinned: true,
                    sendEmail: true,
                    targetAudience: 'active',
                    attachmentIds: [uploadBody.attachment.id],
                }),
            },
            liveEnv,
        );
        expect(publishRes.status).toBe(201);
        const publishBody = (await publishRes.json()) as {
            id: string;
            emailDispatched: boolean;
            emailRecipientCount: number;
        };
        expect(publishBody.emailDispatched).toBe(true);
        expect(publishBody.emailRecipientCount).toBeGreaterThan(15);
        // Jeder Empfänger erhält eine eigene Einzelmail (niemals BCC!)
        expect(brevoPayloads.length).toBe(publishBody.emailRecipientCount);
        for (const payload of brevoPayloads) {
            expect(Array.isArray(payload.to)).toBe(true);
            expect((payload.to as unknown[]).length).toBe(1);
            expect(payload.bcc).toBeUndefined();
            expect(payload.replyTo).toEqual({ email: 'chorisma2000@gmail.com' });
            expect(String(payload.textContent)).toContain('Noten & Learning-Files');
            expect(String(payload.textContent)).toContain(
                'https://e.pcloud.link/publink/show?code=kZLXDtZdpejKLiCMAbvTb833Hwzcpmmmy3y',
            );
            // Multipart-HTML mit CHORisma-Layout, Markdown-Formatierung, PDF-Link & klickbarer Signatur
            expect(typeof payload.htmlContent).toBe('string');
            const html = String(payload.htmlContent);
            expect(html).toContain('<!doctype html>');
            expect(html).toContain('#336799');
            expect(html).toContain('<strong>PDF</strong>');
            expect(html).toContain('Konzertprogramm 2026.pdf');
            expect(html).toContain(
                'href="https://e.pcloud.link/publink/show?code=kZLXDtZdpejKLiCMAbvTb833Hwzcpmmmy3y"',
            );
        }

        // 4. Unauthentifizierter PDF-Abruf wird mit 401 geblockt
        const unauthPdf = await app.request(
            `/api/news/attachments/${uploadBody.attachment.id}`,
            {},
            testEnv,
        );
        expect(unauthPdf.status).toBe(401);

        // 5. Eingeloggtes Mitglied kann den Newsfeed & das PDF abrufen
        const feedRes = await app.request(
            '/api/news',
            { headers: { Authorization: `Bearer ${memberToken}` } },
            testEnv,
        );
        expect(feedRes.status).toBe(200);
        const feedBody = (await feedRes.json()) as {
            posts: Array<{
                id: string;
                title: string;
                attachments: Array<{ id: string; fileName: string }>;
            }>;
        };
        const createdPost = feedBody.posts.find((p) => p.id === publishBody.id);
        expect(createdPost).toBeDefined();
        expect(createdPost!.attachments).toHaveLength(1);

        const pdfRes = await app.request(
            `/api/news/attachments/${uploadBody.attachment.id}`,
            { headers: { Authorization: `Bearer ${memberToken}` } },
            testEnv,
        );
        expect(pdfRes.status).toBe(200);
        expect(pdfRes.headers.get('content-type')).toBe('application/pdf');
        const downloaded = new TextDecoder().decode(await pdfRes.arrayBuffer());
        expect(downloaded).toContain('%PDF-1.4');

        // 6. Löschen des Beitrags bereinigt auch den R2-Speicher
        const delRes = await app.request(
            `/api/board/news/${publishBody.id}`,
            {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${choirDirectorToken}` },
            },
            testEnv,
        );
        expect(delRes.status).toBe(200);
        expect(memoryStorage.store.size).toBe(0);
    });

    it('erlaubt Passwortänderung unter /api/me/change-password und protokolliert im Audit-Log', async () => {
        // Falsches aktuelles Passwort abweisen
        const wrongRes = await app.request(
            '/api/me/change-password',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${memberToken}`,
                },
                body: JSON.stringify({
                    currentPassword: 'FalschesPasswort999!',
                    newPassword: 'NeuesSicheresPasswort2026!',
                }),
            },
            testEnv,
        );
        expect(wrongRes.status).toBe(400);

        // Korrekte Änderung
        const okRes = await app.request(
            '/api/me/change-password',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${memberToken}`,
                },
                body: JSON.stringify({
                    currentPassword: DEV_SEED_PASSWORD,
                    newPassword: 'NeuesSicheresPasswort2026!',
                    revokeOtherSessions: false,
                }),
            },
            testEnv,
        );
        expect(okRes.status).toBe(200);

        // Login mit neuem Passwort klappt
        const newToken = await signInAndGetBearerToken(
            app,
            'mitglied@example.test',
            'NeuesSicheresPasswort2026!',
        );
        expect(newToken).toBeTruthy();

        // Audit-Log: 403 für member/board, 200 für admin inkl. unserer Events
        const boardAuditRes = await app.request(
            '/api/board/audit',
            { headers: { Authorization: `Bearer ${boardToken}` } },
            testEnv,
        );
        expect(boardAuditRes.status).toBe(403);

        const adminAuditRes = await app.request(
            '/api/board/audit',
            { headers: { Authorization: `Bearer ${adminToken}` } },
            testEnv,
        );
        expect(adminAuditRes.status).toBe(200);
        const auditBody = (await adminAuditRes.json()) as {
            logs: Array<{ action: string; summary: string }>;
        };
        const actions = auditBody.logs.map((l) => l.action);
        expect(actions).toContain('news.published');
        expect(actions).toContain('news.deleted');
        expect(actions).toContain('auth.password_changed');
    });

    it('erzeugt gültiges Production Admin-Bootstrap-SQL mit Einmal-Invite (ohne Passwort)', async () => {
        const freshSqlite = new Database(':memory:');
        freshSqlite.pragma('foreign_keys = ON');
        applyDrizzleMigrations(freshSqlite);

        const bootstrap = await buildBootstrapAdminSql({
            firstName: 'Robert',
            lastName: 'Admin',
            email: 'admin-prod@example.test',
            voiceGroup: 'Bass 1',
            memberNumber: 'M-001',
        });

        expect(bootstrap.sql).not.toContain('BEGIN TRANSACTION');
        expect(bootstrap.sql).not.toContain(bootstrap.token);
        expect(bootstrap.inviteUrl).toContain('https://chorisma-leipzig.app/invite?token=');

        freshSqlite.exec(bootstrap.sql);

        const freshDb = drizzle(freshSqlite, { schema }) as unknown as AppDb;
        const freshApp = createApp(freshDb);

        const verifyRes = await freshApp.request(
            `/api/invitations/verify?token=${encodeURIComponent(bootstrap.token)}`,
            {},
            testEnv,
        );
        expect(verifyRes.status).toBe(200);
        const verified = (await verifyRes.json()) as {
            valid: boolean;
            role: string;
            email: string;
        };
        expect(verified).toMatchObject({
            valid: true,
            role: 'admin',
            email: 'admin-prod@example.test',
        });

        freshSqlite.close();
    });

    it('leitet technische pages.dev-Hosts per kanonischem Redirect auf die Custom Domain um', () => {
        expect(
            getCanonicalRedirectUrl(
                new URL('https://chorisma-web-staging.pages.dev/checkin?token=qr-123'),
                'GET',
            ),
        ).toBe('https://staging.chorisma-leipzig.app/checkin?token=qr-123');

        expect(
            getCanonicalRedirectUrl(
                new URL('https://chorisma-web-prod.pages.dev/invite?token=inv-456'),
                'HEAD',
            ),
        ).toBe('https://chorisma-leipzig.app/invite?token=inv-456');

        // Mutierende Requests niemals per 301 umleiten
        expect(
            getCanonicalRedirectUrl(
                new URL('https://chorisma-web-staging.pages.dev/api/auth/sign-in/email'),
                'POST',
            ),
        ).toBeNull();

        // Bereits kanonische Hosts, Localhost & Preview-Deployments nicht umleiten
        expect(
            getCanonicalRedirectUrl(
                new URL('https://staging.chorisma-leipzig.app/checkin?token=qr-123'),
                'GET',
            ),
        ).toBeNull();
        expect(
            getCanonicalRedirectUrl(
                new URL('https://chorisma-leipzig.app/'),
                'GET',
            ),
        ).toBeNull();
        expect(
            getCanonicalRedirectUrl(
                new URL('http://localhost:5173/checkin?token=qr-123'),
                'GET',
            ),
        ).toBeNull();
        expect(
            getCanonicalRedirectUrl(
                new URL('https://abc123.chorisma-web-staging.pages.dev/'),
                'GET',
            ),
        ).toBeNull();
    });
});
