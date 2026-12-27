import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import type { AppDb } from './db/index.js';
import { rehearsals, schema } from './db/schema.js';
import {
    assertSeedAllowed,
    DEV_INVITE_TOKEN,
    DEV_SEED_PASSWORD,
    resolveSeedPassword,
    seedDatabase,
} from './db/seed.js';
import { sha256Hex } from './lib/crypto.js';
import { generateFantasySeedSql } from './db/export-staging-seed-sql.js';
import type { Env } from './env.js';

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

function applyDrizzleMigrations(sqlite: Database.Database): void {
    const __filename = fileURLToPath(import.meta.url);
    const migrationsDir = path.resolve(path.dirname(__filename), '../drizzle');
    const sqlFiles = fs
        .readdirSync(migrationsDir)
        .filter((f) => f.endsWith('.sql'))
        .sort();

    expect(sqlFiles.length).toBeGreaterThan(0);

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

describe('Seed Guard (AGENTS.md §4.1)', () => {
    it('bricht bei APP_ENV="production" hart ab', () => {
        expect(() =>
            assertSeedAllowed({ APP_ENV: 'production', ALLOW_SEED: 'true' }),
        ).toThrow(/production/i);
    });

    it('bricht ab, wenn ALLOW_SEED nicht "true" ist', () => {
        expect(() =>
            assertSeedAllowed({ APP_ENV: 'local', ALLOW_SEED: 'false' }),
        ).toThrow(/ALLOW_SEED/);
        expect(() => assertSeedAllowed({ APP_ENV: 'local' })).toThrow(
            /ALLOW_SEED/,
        );
    });

    it('erlaubt Seed in local/staging mit ALLOW_SEED="true"', () => {
        expect(() =>
            assertSeedAllowed({ APP_ENV: 'local', ALLOW_SEED: 'true' }),
        ).not.toThrow();
        expect(() =>
            assertSeedAllowed({ APP_ENV: 'staging', ALLOW_SEED: 'true' }),
        ).not.toThrow();
    });

    it('erzwingt in APP_ENV="staging" ein eigenes, starkes SEED_PASSWORD (nicht das öffentliche README-Passwort)', () => {
        expect(() =>
            resolveSeedPassword({ APP_ENV: 'staging' }),
        ).toThrow(/SEED_PASSWORD/);
        expect(() =>
            resolveSeedPassword({ APP_ENV: 'staging', SEED_PASSWORD: 'kurz' }),
        ).toThrow(/mindestens 12 Zeichen/);
        expect(() =>
            resolveSeedPassword({
                APP_ENV: 'staging',
                SEED_PASSWORD: DEV_SEED_PASSWORD,
            }),
        ).toThrow(/Demo-Passwort/);
        // Unicode-NFKC-Äquivalenz (Fullwidth "！" wird von Better Auth zu "!" normalisiert)
        expect(() =>
            resolveSeedPassword({
                APP_ENV: 'staging',
                SEED_PASSWORD: 'ChorismaDev2026\uFF01',
            }),
        ).toThrow(/Demo-Passwort/);
        // Zeilenumbrüche (CR/LF) in Secrets ablehnen (Web-Inputs entfernen CR/LF)
        expect(() =>
            resolveSeedPassword({
                APP_ENV: 'staging',
                SEED_PASSWORD: 'Eigenes-Staging-Secret-2026!\n',
            }),
        ).toThrow(/Zeilenumbrüche/);
        expect(() =>
            resolveSeedPassword({
                APP_ENV: 'local',
                SEED_PASSWORD: 'LokalSecret\r\n1234',
            }),
        ).toThrow(/Zeilenumbrüche/);
        expect(
            resolveSeedPassword({
                APP_ENV: 'staging',
                SEED_PASSWORD: 'Eigenes-Staging-Secret-2026!',
            }),
        ).toBe('Eigenes-Staging-Secret-2026!');
        expect(resolveSeedPassword({ APP_ENV: 'local' })).toBe(
            DEV_SEED_PASSWORD,
        );
    });

    it('erzeugt gültiges, FK-sicheres Staging-Seed-SQL inkl. benutzerdefiniertem Passwort & ohne statische Dev-Einladung', async () => {
        const customStagingPassword = 'Eigenes-Staging-Secret-2026!';
        const sql = await generateFantasySeedSql({
            seedPassword: customStagingPassword,
            inviteToken: null,
        });
        expect(sql).toContain('admin@example.test');
        expect(sql).toContain('vorstand@example.test');
        expect(sql).toContain('chorleitung@example.test');
        expect(sql).toContain('mitglied@example.test');
        expect(sql).not.toContain('BEGIN TRANSACTION');
        expect(sql).not.toContain(await sha256Hex(DEV_INVITE_TOKEN));

        const freshSqlite = new Database(':memory:');
        freshSqlite.pragma('foreign_keys = ON');
        applyDrizzleMigrations(freshSqlite);
        freshSqlite.exec(sql);
        const memberCount = (
            freshSqlite.prepare('SELECT count(*) as c FROM members').get() as {
                c: number;
            }
        ).c;
        const userCount = (
            freshSqlite.prepare('SELECT count(*) as c FROM user').get() as {
                c: number;
            }
        ).c;
        const invitationCount = (
            freshSqlite
                .prepare('SELECT count(*) as c FROM invitations')
                .get() as { c: number }
        ).c;
        expect(memberCount).toBe(28);
        expect(userCount).toBe(4);
        expect(invitationCount).toBe(0);

        const freshDb = drizzle(freshSqlite, { schema });
        const freshApp = createApp(freshDb as unknown as AppDb);

        // Öffentliches README-Passwort darf NICHT funktionieren
        const badLogin = await freshApp.request(
            '/api/auth/sign-in/email',
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email: 'admin@example.test',
                    password: DEV_SEED_PASSWORD,
                }),
            },
            testEnv,
        );
        expect(badLogin.status).toBe(401);

        // Benutzerdefiniertes Staging-Passwort funktioniert
        const goodLogin = await freshApp.request(
            '/api/auth/sign-in/email',
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email: 'admin@example.test',
                    password: customStagingPassword,
                }),
            },
            testEnv,
        );
        expect(goodLogin.status).toBe(200);
        freshSqlite.close();
    });
});

describe('API Fundament: Invite-Only Auth, RBAC, Directory-Datenschutz & QR-Check-in', () => {
    let sqlite: Database.Database;
    let db: ReturnType<typeof drizzle<typeof schema>>;
    let app: ReturnType<typeof createApp>;

    beforeAll(async () => {
        sqlite = new Database(':memory:');
        sqlite.pragma('foreign_keys = ON');
        applyDrizzleMigrations(sqlite);
        db = drizzle(sqlite, { schema });
        await seedDatabase(db);
        app = createApp(db as unknown as AppDb);
    });

    it('blockiert öffentliche Registrierung (/api/auth/sign-up/email -> 403)', async () => {
        const res = await app.request(
            '/api/auth/sign-up/email',
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name: 'Unbefugt',
                    email: 'hacker@example.test',
                    password: 'SuperSecretPassword123!',
                }),
            },
            testEnv,
        );
        expect(res.status).toBe(403);
    });

    it('verweigert unauthentifizierten Zugriff auf geschützte Routen (401)', async () => {
        const resDir = await app.request('/api/directory', {}, testEnv);
        const resMe = await app.request('/api/me', {}, testEnv);
        const resBoard = await app.request('/api/board/summary', {}, testEnv);
        expect(resDir.status).toBe(401);
        expect(resMe.status).toBe(401);
        expect(resBoard.status).toBe(401);
    });

    it('erzwingt serverseitige RBAC für Vorstands-Routen', async () => {
        const memberToken = await signInAndGetBearerToken(
            app,
            'mitglied@example.test',
        );
        const boardToken = await signInAndGetBearerToken(
            app,
            'vorstand@example.test',
        );
        const adminToken = await signInAndGetBearerToken(
            app,
            'admin@example.test',
        );

        const memberBoardRes = await app.request(
            '/api/board/summary',
            { headers: { Authorization: `Bearer ${memberToken}` } },
            testEnv,
        );
        expect(memberBoardRes.status).toBe(403);

        const boardRes = await app.request(
            '/api/board/summary',
            { headers: { Authorization: `Bearer ${boardToken}` } },
            testEnv,
        );
        expect(boardRes.status).toBe(200);

        const adminRes = await app.request(
            '/api/board/summary',
            { headers: { Authorization: `Bearer ${adminToken}` } },
            testEnv,
        );
        expect(adminRes.status).toBe(200);
    });

    it('GET /api/directory gibt für member AUSSCHLIESSLICH die 5 freigegebenen Felder zurück', async () => {
        const memberToken = await signInAndGetBearerToken(
            app,
            'mitglied@example.test',
        );
        const res = await app.request(
            '/api/directory',
            { headers: { Authorization: `Bearer ${memberToken}` } },
            testEnv,
        );
        expect(res.status).toBe(200);
        const data = (await res.json()) as {
            members: Record<string, unknown>[];
        };
        expect(data.members.length).toBeGreaterThanOrEqual(20);

        const allowedKeys = [
            'avatarUrl',
            'firstName',
            'id',
            'lastName',
            'nameTag',
            'voiceGroup',
        ];
        for (const entry of data.members) {
            expect(Object.keys(entry).sort()).toEqual(allowedKeys);
            expect(entry).not.toHaveProperty('avatarR2Key');
            expect(entry).not.toHaveProperty('email');
            expect(entry).not.toHaveProperty('phone');
            expect(entry).not.toHaveProperty('address');
            expect(entry).not.toHaveProperty('birthday');
            expect(entry).not.toHaveProperty('tariff');
            expect(entry).not.toHaveProperty('chocolateWish');
        }
    });

    it('prüft das QR-Check-in-Zeitfenster (zu früh / aktiv / zu spät)', async () => {
        const memberToken = await signInAndGetBearerToken(
            app,
            'mitglied@example.test',
        );
        const now = Date.now();

        const futureToken = 'qr-window-test-future-token-123456';
        const openToken = 'qr-window-test-open-token-12345678';
        const closedToken = 'qr-window-test-closed-token-123456';

        db.insert(rehearsals)
            .values([
                {
                    id: crypto.randomUUID(),
                    rehearsalDate: '2099-01-01',
                    startTime: '19:00',
                    endTime: '21:00',
                    title: 'Zukünftige Probe',
                    status: 'scheduled',
                    qrToken: futureToken,
                    checkinOpensAt: new Date(now + 60 * 60 * 1000),
                    checkinClosesAt: new Date(now + 3 * 60 * 60 * 1000),
                    createdAt: new Date(now),
                    updatedAt: new Date(now),
                },
                {
                    id: crypto.randomUUID(),
                    rehearsalDate: '2099-01-08',
                    startTime: '19:00',
                    endTime: '21:00',
                    title: 'Aktive Probe',
                    status: 'scheduled',
                    qrToken: openToken,
                    checkinOpensAt: new Date(now - 30 * 60 * 1000),
                    checkinClosesAt: new Date(now + 60 * 60 * 1000),
                    createdAt: new Date(now),
                    updatedAt: new Date(now),
                },
                {
                    id: crypto.randomUUID(),
                    rehearsalDate: '2099-01-15',
                    startTime: '19:00',
                    endTime: '21:00',
                    title: 'Vergangene Probe',
                    status: 'scheduled',
                    qrToken: closedToken,
                    checkinOpensAt: new Date(now - 3 * 60 * 60 * 1000),
                    checkinClosesAt: new Date(now - 60 * 60 * 1000),
                    createdAt: new Date(now),
                    updatedAt: new Date(now),
                },
            ])
            .run();

        const tooEarly = await app.request(
            '/api/rehearsals/checkin/qr',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${memberToken}`,
                },
                body: JSON.stringify({ token: futureToken }),
            },
            testEnv,
        );
        expect(tooEarly.status).toBe(403);

        const tooLate = await app.request(
            '/api/rehearsals/checkin/qr',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${memberToken}`,
                },
                body: JSON.stringify({ token: closedToken }),
            },
            testEnv,
        );
        expect(tooLate.status).toBe(403);

        const insideWindow = await app.request(
            '/api/rehearsals/checkin/qr',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${memberToken}`,
                },
                body: JSON.stringify({ token: openToken }),
            },
            testEnv,
        );
        expect(insideWindow.status).toBe(200);
        const body = (await insideWindow.json()) as { ok: boolean };
        expect(body.ok).toBe(true);
    });

    it('ermöglicht Einladungs-Annahme per Einmal-Token und lehnt Zweitnutzung ab', async () => {
        const verifyRes = await app.request(
            `/api/invitations/verify?token=${DEV_INVITE_TOKEN}`,
            {},
            testEnv,
        );
        expect(verifyRes.status).toBe(200);

        const acceptRes = await app.request(
            '/api/invitations/accept',
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    token: DEV_INVITE_TOKEN,
                    password: 'NewInvitedPassword2026!',
                }),
            },
            testEnv,
        );
        expect(acceptRes.status).toBe(201);

        // Zweitnutzung muss fehlschlagen
        const reuseRes = await app.request(
            '/api/invitations/accept',
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    token: DEV_INVITE_TOKEN,
                    password: 'AnotherPassword2026!',
                }),
            },
            testEnv,
        );
        expect(reuseRes.status).toBe(404);

        // Neuer Account kann sich sofort einloggen
        const newToken = await signInAndGetBearerToken(
            app,
            'johanna.silberklang@example.test',
            'NewInvitedPassword2026!',
        );
        expect(newToken).toBeTruthy();

        // Prüfe auch DB-Verknüpfung
        const [rehearsalCheck] = await db
            .select()
            .from(rehearsals)
            .where(eq(rehearsals.rehearsalDate, '2099-01-08'))
            .limit(1);
        expect(rehearsalCheck).toBeDefined();
    });
});
